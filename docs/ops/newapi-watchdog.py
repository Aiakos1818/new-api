#!/usr/bin/env python3
# ============================================================================
# 归档（2026-12-04 起不再部署）：new-api 上游连接看门狗
# 用途：检测 "sendq>100KB 且 cwnd<=5" 的病态连接，命中 NEED_HITS 次后重启容器。
# 为什么移除：生产改用 http_protocol=http1 后，单条连接塌陷只影响它自己那个请求，
#   重启反而会掐断健康请求；且节点层问题已由 newapi-nodepicker.py 处理。
# 何时可能重新启用：回退到 HTTP/2（尤其是单连接）时，把 NEED_HITS 调到 3~4，
#   先 DRY_RUN 观察一天，再按文档部署（cron 每分钟）。
# ============================================================================
"""new-api 上游连接看门狗。

症状：new-api 到上游(443)的长期复用连接被丢包打塌（Send-Q 积压 + cwnd 塌到个位数），
因为连接"还活着"，内核/Go 都不会重建，导致所有多路复用请求一起变慢（首字几分钟）。

做法：周期性采样容器网络命名空间里到 :443 的 established 连接，
      若 Send-Q 很大且 cwnd 很小（衰减计数达到 NEED_HITS）则重启容器，让病态连接下岗。

DRY_RUN=True 时只写日志不重启。
用法：
  newapi-watchdog.py           # 采样一次（cron 每分钟调用）
  newapi-watchdog.py --status  # 只打印当前连接状态，便于人工排查
"""
import re
import subprocess
import sys
import time

CONTAINER = "new-api"
COMPOSE_FILE = (
    "/media/shinco_git/e79cc9db-3e12-4072-bddd-a766ef009ccc"
    "/new-api-deploy/docker-compose.yml"
)
DPORT = 443
SENDQ_MIN = 200000   # 字节：发送积压阈值
CWND_MAX = 5         # 段：拥塞窗口上限
NEED_HITS = 2        # 衰减计数达到该值才动手
COOLDOWN = 900       # 两次重启最小间隔（秒）
STATE = "/var/run/newapi-watchdog.state"
LOG = "/var/log/newapi-watchdog.log"
DRY_RUN = True       # 先观察一天，确认无误伤再改 False


def log(msg):
    try:
        with open(LOG, "a") as f:
            f.write("%s %s\n" % (time.strftime("%F %T"), msg))
    except OSError:
        pass


def read_state():
    try:
        hits, last = open(STATE).read().split()[:2]
        return int(hits), float(last)
    except (OSError, ValueError):
        return 0, 0.0


def write_state(hits, last_restart):
    try:
        with open(STATE, "w") as f:
            f.write("%d %d" % (hits, int(last_restart)))
    except OSError:
        pass


def container_pid():
    out = subprocess.run(
        ["docker", "inspect", "-f", "{{.State.Pid}}", CONTAINER],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        universal_newlines=True,
    ).stdout.strip()
    return out if out.isdigit() and out != "0" else None


def connections(pid):
    """返回 [{local, peer, sendq, cwnd, retrans}]"""
    out = subprocess.run(
        [
            "nsenter", "-t", pid, "-n", "ss", "-tinH",
            "state", "established", "( dport = :%d )" % DPORT,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        universal_newlines=True,
    ).stdout
    conns, cur = [], None
    for line in out.splitlines():
        if not line.strip():
            continue
        if cur is None:
            f = line.split()
            if len(f) >= 4 and f[0].isdigit():
                cur = {
                    "sendq": int(f[1]),
                    "local": f[2],
                    "peer": f[3],
                    "cwnd": None,
                    "retrans": None,
                }
        else:
            m = re.search(r"cwnd:(\d+)", line)
            if m:
                cur["cwnd"] = int(m.group(1))
            m = re.search(r"retrans:\d+/(\d+)", line)
            if m:
                cur["retrans"] = int(m.group(1))
            conns.append(cur)
            cur = None
    if cur is not None:
        conns.append(cur)
    return conns


def fmt(c):
    return "%s->%s sendq=%d cwnd=%s retrans=%s" % (
        c["local"], c["peer"], c["sendq"], c["cwnd"], c["retrans"]
    )


def is_bad(c):
    return c["sendq"] > SENDQ_MIN and c["cwnd"] is not None and c["cwnd"] <= CWND_MAX


def main():
    pid = container_pid()
    if not pid:
        log("SKIP container %s not running" % CONTAINER)
        return

    conns = connections(pid)
    if "--status" in sys.argv:
        print("container pid=%s, %d conn(s) to :%d" % (pid, len(conns), DPORT))
        for c in conns:
            print("  %s%s" % (fmt(c), "   <-- BAD" if is_bad(c) else ""))
        return

    bad = [c for c in conns if is_bad(c)]
    hits, last = read_state()

    if not bad:
        # 衰减计数：偶发一次"好转"不清零，避免抖动导致迟迟不触发
        new_hits = max(hits - 1, 0)
        if new_hits != hits:
            write_state(new_hits, last)
        if hits and not new_hits:
            log("CLEAR conns=%d (阈值内)" % len(conns))
        return

    hits = min(hits + 1, NEED_HITS)
    detail = "; ".join(fmt(c) for c in bad)
    log("HIT %d/%d %s" % (hits, NEED_HITS, detail))
    write_state(hits, last)

    if hits < NEED_HITS:
        return
    if time.time() - last < COOLDOWN:
        log("SKIP cooldown (%ds ago)" % int(time.time() - last))
        return
    if DRY_RUN:
        log("DRY_RUN: would restart %s" % CONTAINER)
        write_state(0, last)
        return

    log("ACTION restart %s (bad: %s)" % (CONTAINER, detail))
    subprocess.run(["docker-compose", "-f", COMPOSE_FILE, "restart", CONTAINER])
    log("ACTION done, new pid=%s" % container_pid())
    write_state(0, time.time())


if __name__ == "__main__":
    main()
