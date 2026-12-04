# new-api 生产故障调查记录

- 机器：`192.168.1.210`（shinco-git-hp，Ubuntu 18.04 内核 4.15，4C/31G）
- 域名/入口：`service.citos.cn:13646` → `192.168.1.210:3000`；内网直连 `192.168.1.210:3000`
- 部署：`/media/shinco_git/e79cc9db-3e12-4072-bddd-a766ef009ccc/new-api-deploy/`（compose 项目 `newapideploy`）
- 数据：`postgres:15`（容器 `postgres`，库 `new-api`）+ `redis:latest`（容器 `redis`）
- 上游：`api.deepseek.com`（腾讯 EdgeOne CDN），单渠道 `channel#1 = DeepSeek`
- 记录时间范围：2026-12-01 ～ 2026-12-04

---

## 0. 结论（TL;DR）

同一现象（**客户端长时间等待、new-api 使用日志里看不到失败记录**）由三个不同层次的原因先后造成：

| 阶段 | 根因 | 关键证据 | 处置 |
|---|---|---|---|
| 12-01 白天 | **网口 eno1 反复 link flap**（物理层） | `dmesg` 累计 1765 次 `NIC Link is Down`，19:29 每 2–6 秒一次；`rx_errors +170/10s` | 现场处理网口后归零（19:35 起） |
| 12-01 ～ 12-04 | **HTTP/2 单条复用长连接拥塞窗口塌陷** | `ss` 显示 `cwnd=2 / ssthresh=2 / Send-Q=113KB`，RTT 44ms；重启后 `cwnd` 106→166、90–138Mbps | 1.9 的 `RELAY_*` + 4 分片 + 最终改 `http1` |
| 12-04 20:08 | **DNS 返回的 CDN 边缘节点路由异常** | 该节点 `cwnd=1`、frt p50 7.2s / p95 54.8s、15 分钟 16×500；同域其它节点 10–12ms | 自动选点（nodepicker），frt 回到 p50 375ms |

另外两个长期存在、已修的点：
- **1.8 没有任何上游响应头超时**：连接被静默丢弃时要等内核 `tcp_retries2=15`（≈15 分钟）才失败 → 客户端 5 分钟自己超时，表现为"一直等待中"；失败只写**错误日志**，所以"使用日志"里查不到。
- **1.8 缺 `ReplayableBody`**：连接一断就是 `cannot rewind body after connection loss`（当时 24 小时 390 次）。

---

## 1. 时间线与证据

### 12-01 15:30–15:45　首次大规模挂起
- 15:30:50 开始的一批请求，全部在 **15:45:43 同一秒** 失败（80 个 500），耗时 9m–15m46s。
- 错误文本：`http2: client connection force closed via ClientConn.Close`、`cannot rewind body after connection loss`。
- 当时全部 DeepSeek 流量复用 **1 条** HTTP/2 连接（单条已传 400–889MB）。
- 旧版本 `RELAY_TIMEOUT=0`（无超时），`tcp_retries2=15` → 失败要等约 15 分钟。

### 12-01 19:29–19:35　网口故障被找出并处理
```
e1000e: eno1 NIC Link is Down / Up ... 每 2–6 秒一次
boot 以来 Link Down 累计: 1765 次
10 秒内 rx_errors +170、rx_crc_errors +97
```
- 处理网口（换线/换口）后：**19:35 之后 flap 归零**，`rx_errors` 停止增长。
- 期间 work-desktop → 210 传 237MB 镜像在 78MB 处 TCP 黑洞（`cwnd=1`、`rto=120s`、5 分钟无 ACK），与网口故障一致。

### 12-01 19:56　升级 `new-api-mine:1.9`
- 新版本带来：`RELAY_RESPONSE_HEADER_TIMEOUT`、`RELAY_IDLE_CONN_TIMEOUT`、`ReplayableBody`。
- compose 加：`RELAY_RESPONSE_HEADER_TIMEOUT=120`、`RELAY_IDLE_CONN_TIMEOUT=30`。

### 12-02 全天　验证期
- 消费日志 21,791 条，错误日志 **0**；`timeout awaiting response headers`（120s 兜底）**0 次**。
- 对照升级前 7.5 小时：消费 9,871 / 错误 **473**（4.8%）。

### 12-03 17:15 / 19:00　单连接再次塌陷
- `ss`：`sendq=113760 cwnd=2 rtt:43.95ms retrans:1/1936`（正常 RTT 11–14ms、cwnd 100+）。
- 重启后新连接 `cwnd` 106→166、90–138Mbps，TTFB 回到 0.33–0.76s。
- 结论：**连接"活着但极慢"**（cwnd=2 ≈ 0.5Mbps），内核/Go 都不会主动重建。

### 12-04 17:46　加 HTTP/2 分片
- 渠道 setting 加 `http2_connection_shards: 4` → 请求轮询到 4 条独立 h2 连接。
- 17:15–17:17 期间仍观察到 **4 条里塌了 3 条**（全部指向同一 CDN IP）→ 分片只提供独立窗口，**不提供路径多样性**。

### 12-04 19:53　切换 HTTP/1.1
- 渠道 setting：`"http_protocol":"http1"`、`"http2_connection_shards":1`，重启生效。
- 实测（测试实例 A/B，72 请求/组，全部 200）：h1 比 h2 慢 **+9%～13%**（small 0.35s vs 0.32s），峰值连接数 ≈ 并发数（12 并发时 11 条），无 429。
- 生产峰值并发评估（近 7 天）：每分钟峰值 252 请求、平均耗时 7.59s → **峰值并发 ≈ 32**，连接数压力很小。
- 选择理由：h2 的单连接塌陷会让所有请求一起慢/失败；h1 每请求独立连接，坏一个只影响一个，配合 `ReplayableBody` 可重试。

### 12-04 20:08–20:21　再次变慢（第三个根因）
- 15 分钟：394×200、**14×500**；frt p50 **7.2s** / p95 **54.8s**；所有到上游的连接 `cwnd=1`。
- 排除项：网关 0.2ms/0% 丢包、公网 223.5.5.5 13ms/0% 丢包、new-api 本机 0.9ms、本机 vLLM 即时、出口带宽仅 4Mbps（未饱和）。
- 定位：DNS 只返回 `36.156.231.30`；该 IP 建连偶发 536ms，而同域其它节点 10–12ms：
  `58.221.54.26` / `223.215.161.220` / `114.237.67.202` 均正常，`119.188.220.215` 已失效。
- 处置：先把 `api.deepseek.com` 钉到 3 个健康 IP（临时 `extra_hosts`）→ frt p50 **375ms** / p95 **768ms**、type=5 归零、cwnd 160–626。

### 12-04 20:28　改为自动选点（不写死 yml）
- 移除 compose 里的 `extra_hosts`，改由 `newapi-nodepicker.py` 维护**容器内 `/etc/hosts`**（`docker exec` 原地改写，不重启）。
- 效果：hosts = 3 个健康 IP，`36.156.231.30` 被标记 SUSPECT 排除；连跑多次不抖动。

---

## 2. 根因分析（如何判定）

### A. 物理层：网口 flap
- 判定：`dmesg -T | grep "eno1 NIC Link is Down"` 频率 + `/sys/class/net/eno1/carrier` 采样 + `rx_errors` 增量。
- 特征：全部连接同时异常、SSH 间歇超时、大文件传输卡死。
- 处置：换线/换交换机端口（软件侧可临时关 EEE、固定速率）。

### B. 传输层：HTTP/2 共享连接拥塞窗口塌陷
- 判定：
  ```bash
  PID=$(sudo docker inspect -f '{{.State.Pid}}' new-api)
  sudo nsenter -t $PID -n ss -tnpi state established '( dport = :443 )'
  ```
  看 `Send-Q`（应用积压）与 `cwnd/ssthresh`（拥塞窗口）。典型病态：`sendq>100KB && cwnd<=5`。
- 特征：**小请求正常、大请求/长流极慢**；连接不报错所以不会重建；重启立刻恢复。
- 机理：丢包 → cwnd 反复减半到 2（≈0.5Mbps），h2 把所有流挤在这一条上；连接"活着"所以不自愈。
- 处置：`RELAY_IDLE_CONN_TIMEOUT=30`（空闲回收）、h2 分片、最终改 `http1`、watchdog 观测。

### C. 对端：CDN 边缘节点失效/劣化
- 判定：对同一域名逐个 IP 做带 SNI 的探测（`curl --resolve`），比较 connect/TTFB 与成功率；对比其它站点排除本地出口问题。
- 特征：DNS 只给一个 IP；该 IP 正常但抖动/丢包；换 IP 立刻恢复。
- 处置：自动选点（nodepicker）。

---

## 3. 现行生产配置

| 项 | 值 |
|---|---|
| 镜像 | `new-api-mine:1.9`（`v1.0.0-rc.24-mine1.9`） |
| 上游协议 | 渠道 setting：`"http_protocol":"http1"`、`"http2_connection_shards":1` |
| 超时 | `RELAY_RESPONSE_HEADER_TIMEOUT=120`、`RELAY_IDLE_CONN_TIMEOUT=30` |
| 日志 | `ERROR_LOG_ENABLED=true`（失败请求进"错误"日志，不是"使用日志"） |
| 节点优选 | `/usr/local/bin/newapi-nodepicker.py`，root cron 每分钟 |
| 连接观测 | `/usr/local/bin/newapi-watchdog.py`，root cron 每分钟，`DRY_RUN=True`（只记录不重启） |
| 候选节点 | `/etc/newapi-nodepicker/candidates.txt` |
| 日志文件 | `/var/log/newapi-nodepicker.log`、`/var/log/newapi-watchdog.log` |

> 说明：`http1` 下单条连接塌陷只影响它自己那个请求，**不需要靠重启补救**（重启反而会切断健康请求），因此 watchdog 保持 dry-run 仅作观测。只有回退到 h2 时才考虑启用自动重启。

---

## 4. 运维手册

### 4.1 巡检（只读）
```bash
# 版本与健康
curl -s localhost:3000/api/status | grep -oE '"version":"[^"]*"'
sudo docker ps --format '{{.Names}}|{{.Image}}|{{.Status}}' | grep new-api

# 近 15 分钟：状态码 / 首字
sudo docker logs --since 15m new-api 2>&1 | grep '| relay |' \
  | sed -E 's/.*\| relay \| [0-9a-zA-Z]+ \| ([0-9]{3}).*/\1/' | sort | uniq -c
sudo docker exec postgres psql -U root -d new-api -Atc \
 "select count(*), percentile_disc(0.5) within group (order by (other::json->>'frt')::int),
         percentile_disc(0.95) within group (order by (other::json->>'frt')::int)
  from logs where type=2 and created_at >= extract(epoch from now())::bigint-900"

# 错误日志（type=5）
sudo docker exec postgres psql -U root -d new-api -Atc \
 "select left(content,80), count(*) from logs where type=5 and created_at >= extract(epoch from now())::bigint-3600 group by 1 order by 2 desc"

# 上游连接落点与窗口
PID=$(sudo docker inspect -f '{{.State.Pid}}' new-api)
sudo nsenter -t $PID -n ss -tnH state established '( dport = :443 )' | awk '{print $4}' | sort | uniq -c
sudo nsenter -t $PID -n ss -tnpi state established '( dport = :443 )' | grep -oE 'cwnd:[0-9]+|sendq' 

# 网口
dmesg -T | grep 'eno1 NIC Link is Down' | tail -3
cat /sys/class/net/eno1/carrier /sys/class/net/eno1/statistics/rx_errors

# 节点优选 / 观测
sudo python3 /usr/local/bin/newapi-nodepicker.py --status
sudo tail -5 /var/log/newapi-nodepicker.log /var/log/newapi-watchdog.log
```

### 4.2 现象 → 判断
| 现象 | 先看 | 结论 |
|---|---|---|
| 首字几十秒~几分钟、有慢请求但也有 200 | `ss` 的 `sendq/cwnd` | 连接拥塞窗口塌陷（B） |
| 大量 500 且集中在同一秒 | `docker logs` 的 500 时间分布 + `ss` | 共享连接被对端重置（B） |
| 全部请求都慢、小请求也慢 | 逐个 IP `curl --resolve` | 当前 CDN 节点劣化（C） |
| 所有连接同时断、SSH 也卡 | `dmesg` eno1 flap、`rx_errors` | 物理层（A） |

### 4.3 回退
```bash
cd /media/shinco_git/<uuid>/new-api-deploy
# 1) 回 1.8（不推荐，会失去 RELAY_* 与 ReplayableBody）
sed -i 's/image: new-api-mine:1.9/image: new-api-mine:1.8/' docker-compose.yml
sudo docker-compose up -d new-api
# 然后把渠道 setting 里的 http_protocol 去掉（1.8 不认识该字段，会回落到 h2）
# 2) 回 h2
#    渠道 setting 加回 "http2_connection_shards":4、去掉 "http_protocol"
# 3) compose 历史备份
ls docker-compose.yml.bak.*
```

### 4.4 应急
- 单条连接塌陷（h2 时代）：`sudo docker-compose restart new-api`
- 节点劣化：`sudo vi /etc/newapi-nodepicker/candidates.txt` 增删 IP，然后
  `sudo python3 /usr/local/bin/newapi-nodepicker.py`（会自动改容器 hosts，无需重启）
- 需要立刻跳过某节点：直接把它的 IP 从 `candidates.txt` 删除

---

## 5. 资产清单

| 文件 | 说明 |
|---|---|
| `docker-compose.yml` | 当前（1.9 + http1 + RELAY_*） |
| `docker-compose.yml.bak.20261201191100` | 1.9 升级前的 1.8 原始配置 |
| `docker-compose.yml.bak.20261201195607` | 1.8 + RELAY_* |
| `docker-compose.yml.bak.20261204202059` | h1 切换前（h2 + 4 分片） |
| `docker-compose.yml.bak.20261204202811` | 带 extra_hosts 的版本（已废弃） |
| `channels_id1_setting.bak.20261204174641` | 渠道设置（h2 + shards=4） |
| `newapi_pre19.dump` | 升级 1.9 前的数据库快照（pg_dump -Fc，75.8MB） |
| `new-api-mine_1.9.tar` / `_1.8.tar` / `_1.7.tar` | 离线镜像 |
| `/usr/local/bin/newapi-nodepicker.py` | CDN 节点自动优选 |
| `/usr/local/bin/newapi-watchdog.py` | 连接健康观测（dry-run） |
| `/etc/newapi-nodepicker/candidates.txt` | 候选节点列表 |
| `/var/log/newapi-nodepicker.log`、`/var/log/newapi-watchdog.log` | 运行日志 |

---

## 6. 关键数字速查

| 项 | 值 |
|---|---|
| `tcp_retries2` | 15 → 内核放弃重传约 **15 分钟** |
| DeepSeek 边缘空闲关闭 | 实测 **<60 秒** |
| `RELAY_IDLE_CONN_TIMEOUT` | 30（必须 < 上游空闲关闭） |
| `RELAY_RESPONSE_HEADER_TIMEOUT` | 120（只管"等响应头"，不管 body 停顿） |
| `STREAMING_TIMEOUT` | 300（body 无数据空闲超时；**偶尔挤数据的慢连接不会触发**） |
| h1 vs h2 延迟代价 | +9%～13% |
| 生产峰值并发 | ≈32（每分钟峰值 252 请求、平均 7.59s） |
| 故障判定阈值 | `sendq>100KB && cwnd<=5`（≥2 条连接即判节点带病） |

---

## 7. 未做 / 后续建议

1. **开启请求重试（RetryTimes）要谨慎**：当前 `RetryTimes=0`。开启后能减少 500，但流式响应若已向客户端写出再重试会**重复输出**；需要先在测试实例验证。
2. **根本改善出口**：办公室出口高峰期丢包时，h1/分片都只是缓解。长期可考虑给该渠道配稳定代理（渠道设置 `proxy`），或在云上部署 new-api 反代。
3. **watchdog 是否启用自动重启**：仅在回退到 h2 时考虑（`NEED_HITS` 建议 3，避免把 2 分钟的抖动换成一批客户端报错）。
4. **`aiakos-server` 的 8000/8001 后端**（qwen3.8-27b / flash-next）当时未启动，与本机 new-api 无关，需要时单独拉起。
