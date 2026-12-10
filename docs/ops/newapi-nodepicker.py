#!/usr/bin/env python3
"""new-api 上游 CDN 节点自动优选（不依赖 compose 的 extra_hosts）。

思路：每 2 分钟检查一次“当前首选还健康吗”，健康就什么都不做；
只有首选不行了，才重新测一轮候选并改写容器 /etc/hosts。

健康判据（只两条）：
  1) GET /v1/models 探测 3 次，>=2 次成功，且建连中位数 <= 0.20s
     （实测好节点 10~13ms，坏节点/CloudFront 0.5~1.2s，差距很大）
  2) 对首选额外做 1 次真实小 POST（max_tokens=1）：连续 POST_FAIL_HITS 次失败
     才判坏（防“能连但大包卡死”，也只对首选做，不影响其它候选）

首选不健康时：全部候选各测 3 次 GET，按建连中位数排序；从上往下试 POST，
第一个 POST 不失败的作为首选，再补两个健康节点兜底。

用法：
  newapi-nodepicker.py            # 跑一次（cron 每 2 分钟）
  newapi-nodepicker.py --status   # 只看候选与当前 hosts，不写
"""
import ipaddress
import os
import re
import subprocess
import sys
import time

CONTAINER = "new-api"
HOST = "api.deepseek.com"
CANDIDATES_FILE = "/etc/newapi-nodepicker/candidates.txt"
LOG = "/var/log/newapi-nodepicker.log"
POSTFAIL_STATE = "/var/run/newapi-nodepicker.postfail"

GET_TIMEOUT = 2
GET_TRIES = 3
MIN_OK = 2
CONN_MED_BAD = 0.20      # 建连中位数上限
POST_TIMEOUT = 6
POST_FAIL_HITS = 2       # 首选连续这么多次 POST 失败才判坏
MAX_WRITE = 3


def log(msg):
    try:
        with open(LOG, "a") as f:
            f.write("%s %s\n" % (time.strftime("%F %T"), msg))
    except OSError:
        pass


def run(cmd, timeout=15):
    try:
        p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                           universal_newlines=True, timeout=timeout)
        return p.stdout or ""
    except Exception:
        return ""


def is_ipv4(s):
    try:
        ipaddress.IPv4Address(s)
        return True
    except Exception:
        return False


def container_pid():
    out = run(["docker", "inspect", "-f", "{{.State.Pid}}", CONTAINER]).strip()
    return out if out.isdigit() and out != "0" else None


def current_peer_ips(pid):
    if not pid:
        return set()
    out = run(["nsenter", "-t", pid, "-n", "ss", "-tnH", "state", "established",
               "( dport = :443 )"])
    ips = set()
    for line in out.splitlines():
        f = line.split()
        if len(f) >= 4:
            ip = f[3].rsplit(":", 1)[0]
            if is_ipv4(ip):
                ips.add(ip)
    return ips


def log_peer_ips():
    out = run(["docker", "logs", "--since", "30m", CONTAINER], timeout=60)
    ips = set()
    for m in re.finditer(r"->(\d{1,3}(?:\.\d{1,3}){3}):443", out):
        if is_ipv4(m.group(1)):
            ips.add(m.group(1))
    return ips


def dns_ips():
    out = run(["dig", "+short", "+time=2", "+tries=1", "@223.5.5.5", HOST, "A"], timeout=6)
    ips = {t for t in out.split() if is_ipv4(t)}
    if not ips:
        out = run(["getent", "ahosts", HOST])
        ips = {f[0] for f in (l.split() for l in out.splitlines()) if f and is_ipv4(f[0])}
    return ips


def file_ips():
    ips = set()
    try:
        for line in open(CANDIDATES_FILE):
            for tok in line.split():
                if is_ipv4(tok):
                    ips.add(tok)
    except OSError:
        pass
    return ips


def candidates(pid):
    return sorted(file_ips() | current_peer_ips(pid) | log_peer_ips() | dns_ips())


def channel_info():
    """channel#1 的上游 key 与首个模型（用于真实 POST 探测）。"""
    out = run(["docker", "exec", "postgres", "psql", "-U", "root", "-d", "new-api",
               "-Atc",
               "select key || chr(124) || split_part(models, chr(44), 1) "
               "from channels where id=1"], timeout=15).strip()
    if "|" in out:
        key, model = out.split("|", 1)
        return (key.strip() or None), (model.strip() or None)
    return None, None


def probe_get(ip):
    """3 次 GET /v1/models（401 也算可达），返回 (ok, median_connect)。"""
    conns, ok = [], 0
    for _ in range(GET_TRIES):
        out = run(["curl", "-s", "-o", "/dev/null", "-m", str(GET_TIMEOUT),
                   "--resolve", "%s:443:%s" % (HOST, ip),
                   "-w", "%{http_code} %{time_connect}",
                   "https://%s/v1/models" % HOST], timeout=GET_TIMEOUT + 3).strip()
        parts = out.split()
        if len(parts) >= 2 and parts[0] in ("200", "401"):
            ok += 1
            try:
                conns.append(float(parts[1]))
            except ValueError:
                pass
    if not conns:
        return ok, None
    conns.sort()
    return ok, conns[len(conns) // 2]


def probe_post(ip, key, model):
    """一次真实小 POST；返回 True/False/None（None=没 key,不判）。"""
    if not key or not model:
        return None
    body = ('{"model":"%s","max_tokens":1,"messages":'
            '[{"role":"user","content":"hi"}]}') % model
    out = run(["curl", "-s", "-o", "/dev/null", "-m", str(POST_TIMEOUT),
               "--resolve", "%s:443:%s" % (HOST, ip),
               "-H", "Authorization: Bearer %s" % key,
               "-H", "Content-Type: application/json",
               "-d", body,
               "-w", "%{http_code}",
               "https://%s/v1/chat/completions" % HOST],
              timeout=POST_TIMEOUT + 3).strip()
    return out.split()[0] == "200" if out else False


def good(ok, med):
    return ok >= MIN_OK and med is not None and med <= CONN_MED_BAD


def update_postfail(ip, pok):
    """只记当前 IP 的连续 POST 失败次数。"""
    st_ip, n = None, 0
    try:
        parts = open(POSTFAIL_STATE).read().split()
        if len(parts) == 2 and is_ipv4(parts[0]):
            st_ip, n = parts[0], int(parts[1])
    except (OSError, ValueError):
        pass
    if st_ip != ip:
        n = 0
    n = n + 1 if pok is False else 0
    try:
        with open(POSTFAIL_STATE, "w") as f:
            f.write("%s %d\n" % (ip, min(n, POST_FAIL_HITS)))
    except OSError:
        pass
    return n


def read_hosts():
    out = run(["docker", "exec", "-u", "0", CONTAINER, "sh", "-c",
               "grep 'api.deepseek.com' /etc/hosts 2>/dev/null || true"])
    ips = []
    for line in out.splitlines():
        f = line.split()
        if len(f) > 1 and is_ipv4(f[0]) and HOST in f[1]:
            ips.append(f[0])
    return ips


def write_hosts(ips):
    lines = "".join('\n%s\t%s' % (ip, HOST) for ip in ips)
    script = ('set -e; grep -v "api.deepseek.com" /etc/hosts > /tmp/np.$$ || true; '
              'printf "%s\\n" >> /tmp/np.$$; cat /tmp/np.$$ > /etc/hosts; rm -f /tmp/np.$$') % lines
    run(["docker", "exec", "-u", "0", CONTAINER, "sh", "-c", script], timeout=20)
    return read_hosts()


def main():
    pid = container_pid()
    if not pid:
        log("SKIP container %s not running" % CONTAINER)
        return

    key, model = channel_info()
    cur = read_hosts()

    if "--status" in sys.argv:
        print("当前 hosts: %s" % (cur or "(无)"))
        for ip in candidates(pid):
            ok, med = probe_get(ip)
            print("  %-16s ok=%d/%d conn=%s" % (
                ip, ok, GET_TRIES, "%.3fs" % med if med is not None else "-"))
        return

    # 1) 闸门：首选健康就直接退出，绝不改写
    if cur:
        ok, med = probe_get(cur[0])
        if not good(ok, med):
            log("DEGRADED first=%s ok=%d med=%s -> 重新选点" % (
                cur[0], ok, "-" if med is None else "%.3fs" % med))
        else:
            pok = probe_post(cur[0], key, model)
            n = update_postfail(cur[0], pok)
            if not (pok is False and n >= POST_FAIL_HITS):
                return  # 健康，什么都不做
            log("DEGRADED first=%s POST 连续失败 %d 次 -> 重新选点" % (cur[0], n))

    # 2) 首选不健康：测全部候选，按建连中位数排序
    results = {}
    for ip in candidates(pid):
        ok, med = probe_get(ip)
        if good(ok, med):
            results[ip] = med
    if not results:
        log("WARN 无健康候选，保持现状 %s" % cur)
        return
    ranked = sorted(results, key=lambda ip: results[ip])

    # 3) 从上往下试 POST，第一个不失败的当首选
    pick = ranked[0]
    for ip in ranked[:3]:
        if probe_post(ip, key, model) is not False:
            pick = ip
            break

    good_ips = [pick] + [ip for ip in ranked if ip != pick][:MAX_WRITE - 1]
    # 只有首选变化、或当前 hosts 里有条目不可达时才改写；尾部顺序变化不动
    if cur and cur[0] == good_ips[0] and all(ip in results for ip in cur):
        return
    if good_ips == cur[:MAX_WRITE]:
        return
    got = write_hosts(good_ips)
    update_postfail(pick, True)
    log("SET hosts=%s (was %s) ranked=%s" % (
        got, cur, ", ".join("%s:%.3fs" % (ip, results[ip]) for ip in ranked)))


if __name__ == "__main__":
    main()
