# new-api 构建与升级踩坑记录（mine 分支）

> 记录在 work-desktop（`/home/aiakos/Desktop/docker/source-code/new-api`，git 2.25 / docker 26）上构建 `new-api-mine:*` 镜像、以及把 mine 分支 rebase 到上游时踩到的坑与既定做法。
> 上游：`origin = https://github.com/QuantumNous/new-api`；推送目标：`fork = https://github.com/Aiakos1818/new-api`。

## 1. 一次性环境事实

| 项 | 事实 | 影响 |
|---|---|---|
| GitHub 直连 | work-desktop 直连 GitHub 超时 | `fetch` / `push` 必须走代理：`https_proxy=http://127.0.0.1:12344` |
| docker.io | DNS 被污染（`auth.docker.io` 解析到 157.240.16.50），BuildKit 解析 pinned digest 必失败 | 先 `docker pull` 基础镜像（dockerd 配了 `HTTP_PROXY=localhost:12344`，能拉），再 **`DOCKER_BUILDKIT=0`** 构建 |
| debian apt | 官方源 `Packages`(8.79MB) 卡死 | 用 `mirrors.aliyun.com`（见 §4） |
| 本机 Go / gofmt | 系统 Go 太老（不支持泛型），`gofmt` 会对 `types.Set[string]` 报 `expected expression`，`go vet` 会因 sum.golang.org 超时报错 | 本机 Go 工具链结论不可信；编译/校验只在 `golang:1.26.1-alpine` 容器或 docker build 里做 |
| `main.go` | `//go:embed web/dist` | 没有 dist 时单独 `go build ./...` 必失败，只能走多阶段构建 |
| 镜像 tar 搬运 | 210 的 eno1 曾持续 link flap，跨网段长连接会黑洞 | 大文件传输走「work-desktop → 本机 → 210」两跳（237MB 实测 3s） |

## 2. 标准构建命令

```bash
cd /home/aiakos/Desktop/docker/source-code/new-api

# 基础镜像先拉下来（走 dockerd 的代理）
docker pull oven/bun:1.4.0
docker pull golang:1.26.1-alpine
docker pull debian:bookworm-slim

# 经典 builder + Go 代理
DOCKER_BUILDKIT=0 docker build \
  --network=host \
  --build-arg GOPROXY="https://goproxy.cn,direct" \
  -t new-api-mine:1.9 .
```

后台执行时**子 shell 里必须自带 `cd`**，否则 `nohup` 会在家目录找不到 Dockerfile。

## 3. 校验（构建能过 ≠ 前端没问题）

`bun run build` = rsbuild(SWC)，**不做类型检查**；TS 错误只会在浏览器里炸。所以单独建一个临时 Dockerfile 跑类型检查，`bun install` 层缓存可复用（秒级进入 typecheck）：

```dockerfile
# /tmp/tc.Dockerfile
FROM oven/bun:1.4.0
WORKDIR /build/web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY ./pkg /build/pkg          # 必须：features/pricing/lib/__tests__ 引用 pkg/billingexpr/testdata/*.json
COPY ./web ./
RUN bun run typecheck          # tsgo -b
```

```bash
DOCKER_BUILDKIT=0 docker build -f /tmp/tc.Dockerfile -t new-api-web-tc .
```

lint：`bun run lint`（oxlint）在上游仓库本身就有 ~195 error，**别把全绿当目标**；只要求自己新增/改动的文件不引入新错。写代码时注意：

- `import { type X } from 'y'` → 用 `import type { X } from 'y'`（`no-import-type-side-effects`）
- 组件文件里只导出组件；helper/类型挪到 `*-utils.ts` 或 `lib/*.ts`（`react/only-export-components`）
- 别在 `.map()` 回调里塞 `{/* eslint-disable-next-line */}`，会破坏 JSX 语法（TS1128）；优先用稳定 key
- 给 `ApiKey` 之类的类型加字段后，记得同步测试里的 fixture

## 4. Dockerfile 上必须保留 / 必须对齐上游的点

自己加的（不要丢）：

```dockerfile
ARG GOPROXY=https://goproxy.cn,direct
ENV GOPROXY=${GOPROXY}

RUN sed -i 's|http://deb.debian.org|http://mirrors.aliyun.com|g; s|http://security.debian.org/debian-security|http://mirrors.aliyun.com/debian-security|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates tzdata libasan8 wget \
    && rm -rf /var/lib/apt/lists/* && update-ca-certificates
```

- bookworm 用 **deb822** 的 `/etc/apt/sources.list.d/debian.sources`；sed 要连 URI 一起替换，否则会出现 `/debian-security/debian-security` 这种双路径
- `ADD relaykit/go.mod ./relaykit/go.mod` **不能删**：`relaykit/` 是独立 go module（replace），缺它 `go mod download` 会失败
- `VERSION` 文件在 upstream main 里是空的 → `/api/status` 的 `"version":""`，无法判断线上镜像。mine 分支写死（如 `v1.0.0-rc.24-mine1.9`），ldflags 与前端 `VITE_REACT_APP_VERSION` 都读它；改 `VERSION` 会使前端层缓存失效、重跑 `bun build`

## 5. rebase 到上游的既定流程

```bash
git fetch origin
git branch -f backup/pre-rebase-<旧版本> main     # 救命分支，也要 push 到 fork
git rebase origin/main                            # git 2.25 走 am 后端
```

rebase 期间的坑：

- 状态目录是 **`.git/rebase-apply`**（不是 `rebase-merge`）；脚本判断"是否还在 rebase"要看这个
- 上游已删除 `web/classic`、并把 `web/default` 上移为 `web/`：`web/classic/**` 冲突一律 `git rm`；`web/default/**` 只有一部分能被 rename 检测到，其余会报 `could not open web/src/...`
- 策略：**前端冲突一律取上游**（`git checkout --ours` / `git rm`），后端逐个手工合并；自定义前端 UI 之后作为独立提交移植到 `web/src`
- 只涉及被删前端的提交会变成空提交，需 `git rebase --skip`（先确认它的内容没被前面提交带上）
- 语义冲突示例：上游把令牌缓存写成 `invalidateTokenCacheForMutation` / `invalidateTokensCache`，旧代码里的 `cacheSetToken` / `shouldUpdateRedis` 要换成失效语义，否则 `go build` 才报错
- 后端行为差异也要复核：1.9 的令牌更新走 `Select(...)` 白名单，新增列（`quota_reset_*` 等）必须同步加进 Select 列表

push 到 fork：

```bash
export https_proxy=http://127.0.0.1:12344
git fetch fork
git push --force-with-lease fork main                 # 不先 fetch 会报 stale info
git push fork backup/pre-rebase-1.8
```

## 6. 前端 i18n

新版 locale 是**嵌套结构**：`web/src/i18n/locales/{en,zh}.json` → `{ "translation": { "English key": "值", ... } }`（key 就是英文原文）。批量补 key 时：

- diff 要在 `["translation"]` 子对象上做，插入点定位到最后一个 `  }` 之前，缩进 4 空格
- 只有在真的有新增时才给上一条补逗号，否则产生 trailing comma → rsbuild 报 `JSON parse error: Unexpected character }`
- 写完必须 `json.load` 校验一遍

## 7. 部署侧（210 生产）

- compose：`/media/shinco_git/<uuid>/new-api-deploy/docker-compose.yml`（project `newapideploy`，`docker-compose` 1.17，需 `sudo`）
- 数据在 **postgres:15**（`pg_data` 卷）+ `redis:latest`；`./data` 只是上传目录
- 换版本 = 改 `image` + `docker-compose up -d new-api`（只重建应用，约 10–20s）；`docker load` 用同目录下的 `new-api-mine_*.tar`
- **1.9 启动会跑 `MigrateRetiredFrontendOptions`**：把主题选项 `theme`(classic) 退役成 `theme.frontend=default`，界面必然变新版（1.9 已无 classic 前端）。回退 1.8 后若界面不对，改回：`update options set value='classic' where key='theme.frontend'`（约 60s 内由 SYNC_FREQUENCY 生效，无需重启）
- 保险材料：`docker-compose.yml.bak.<时间戳>`、升级前 `newapi_pre19.dump`（`pg_dump -Fc -Z6`）、上一版镜像
- 缓解上游连接问题的两个旋钮（1.9 起支持，1.8 会忽略）：
  - `RELAY_RESPONSE_HEADER_TIMEOUT=120` —— 等待上游响应头上限。默认 1800；不设的话，连接被静默丢弃时只能等内核 `tcp_retries2=15`（≈15 分钟）才失败，表现为客户端"一直等待中"且"使用日志"里查不到（失败只写错误日志）
  - `RELAY_IDLE_CONN_TIMEOUT=30` —— 空闲连接回收，必须短于 DeepSeek 边缘（腾讯云 EdgeOne）实测 <60s 的空闲关闭，避免复用僵尸连接
  - 1.9 还带了 `ReplayableBody`（请求体可重放），连接断开后能重发而不是直接 500
- **上游传输协议（生产默认 http1，2026-12-04 起）**：渠道 `setting` 设 `"http_protocol":"http1"` + `"http2_connection_shards":1`（http1 下 shards 必须为 1，否则校验拒绝）。原因：本链路到 DeepSeek CDN 会间歇丢包，h2 的“所有请求共用一条 TCP”一旦被打塌（cwnd→1~2、Send-Q 积压、连接还活着不自愈）就是全员 2~7 分钟；h1 每请求独立连接，坏一个只影响一个，配合 `ReplayableBody` 可自动重试。实测代价约 +9~13% 总耗时（small/med），峰值连接数≈并发数（生产峰值并发约 32，实测 12 并发时 11 条连接，无 429）
  - 验证：`nsenter -t $(docker inspect -f '{{.State.Pid}}' new-api) -n ss -tnH state established '( dport = :443 )' | wc -l`（h1 应随并发增长，h2 恒为 1~2）
  - 回退：把 `http_protocol` 去掉、`http2_connection_shards` 设回 4，然后 `docker-compose restart new-api`
- **上游 CDN 节点钉定（2026-12-04，临时）**：`api.deepseek.com` 的 DNS 只返回 `36.156.231.30`，该节点当时路由异常（所有连接 cwnd=1、frt p50 7.2s / p95 54.8s、15 分钟 16×500），而同域其它历史节点（58.221.54.26 / 223.215.161.220 / 114.237.67.202）实测 10–12ms 正常。处置：compose 里加 `extra_hosts` 固定 3 个健康节点（第一个优先，其余兜底）：
  ```yaml
    extra_hosts:
      - "api.deepseek.com:58.221.54.26"
      - "api.deepseek.com:223.215.161.220"
      - "api.deepseek.com:114.237.67.202"
  ```
  效果：frt p50 375ms / p95 768ms，type=5 归零，cwnd 160–626。
  - 验证：`docker exec new-api sh -c "grep deepseek /etc/hosts"`、`nsenter -t $(docker inspect -f '{{.State.Pid}}' new-api) -n ss -tnH state established '( dport = :443 )'`
  - 注意：这是绕过坏节点的临时手段，牺牲了 DNS 层面的自动切换；若线上再变慢，先按上一条命令看连接落在哪个 IP，再换 `extra_hosts` 列表（compose 备份在 `docker-compose.yml.bak.*`）
  - 附带收益：本机无 IPv6 路由，而 DNS 会返回 AAAA 记录；钉定 IPv4 后不再尝试 IPv6
- **h2 备选**：`"http2_connection_shards": 4`（1–8）把请求轮询到 N 条独立 h2 连接。注意分片只带来“独立 TCP 窗口”，**不带来路径多样性**（同一 host 解析到同一 CDN IP，实测 4 条里有 3 条同时塌），因此不能隔离链路级丢包

## 8. 生产运维：上游连接看门狗（watchdog）

**病症**：new-api 到上游(443)的长连接被路径丢包打塌 —— `cwnd` 塌到 2~5 段、`Send-Q` 积压，但连接"还活着"（偶尔能挤过数据），内核和 Go 都不会重建它。因为 HTTP/2 把请求都多路复用在这一条上，表现为**首字 1~3 分钟**、偶发 `stream error: INTERNAL_ERROR`（500）。实测事故：`sendq=113760 cwnd=2 rtt=44ms`；同期健康大包上传是 `sendq=267014 cwnd=38` → **真正的判别信号是 `cwnd<=5`**。

**部署**
- 脚本：`/usr/local/bin/newapi-watchdog.py`（root，755）
- root cron：`* * * * * /usr/local/bin/newapi-watchdog.py >/dev/null 2>&1`
- 日志 `/var/log/newapi-watchdog.log`，状态 `/var/run/newapi-watchdog.state`

**判定与参数**
```
SENDQ_MIN = 100000   # 发送积压 >100KB
CWND_MAX  = 5        # 且拥塞窗口 <=5 段
NEED_HITS = 2        # 衰减计数（未命中 -1 而不是清零，抗抖动）
COOLDOWN  = 900      # 两次重启至少间隔 15 分钟
DRY_RUN   = True     # 只记录不重启；确认无误后改 False
```
触发延迟：`NEED_HITS=2` → 约 1~2 分钟（cron 每分钟一次）。

**操作**
```bash
sudo python3 /usr/local/bin/newapi-watchdog.py --status   # 看各连接 sendq/cwnd（BAD 标记）
sudo tail -f /var/log/newapi-watchdog.log                 # HIT/CLEAR/ACTION 记录
sudo sed -i 's/DRY_RUN = True/DRY_RUN = False/' /usr/local/bin/newapi-watchdog.py   # 开启自动重启
sudo crontab -e                                           # 删除那行即可停用
```
日志样例（dry-run）：`HIT 1/2 ... sendq=113760 cwnd=2` → `HIT 2/2 ...` → `DRY_RUN: would restart new-api`

**注意**：重启约 2s；会掐断在途 SSE 流（客户端一般会重试）；`BATCH_UPDATE_INTERVAL=5s` 的用量增量最多丢 5 秒（计费影响可忽略）。

**与 http1 的关系**：生产切到 `http_protocol=http1` 后，单条连接塌陷只拖慢它自己的那个请求，**重启不再是必要的补救**（反而会掐断其他健康请求）。此时 watchdog 建议保持 `DRY_RUN=True` 仅作观测/告警，不要开自动重启；只有回退到 h2 时才考虑启用自动重启。

**可选：每天 03:00 兜底重启**（当前未启用）
```
0 3 * * * cd /media/shinco_git/<uuid>/new-api-deploy && docker-compose restart new-api
```

## 9. 代码级禁忌（上游文档没写、我们必须守）

- **SSE 不能被 gzip 压缩**：`main.go` 里 `//server.Use(gzip.Gzip(gzip.DefaultCompression))` 是故意注释掉的；引入任何压缩中间件都要排除 `text/event-stream`，否则流式响应会卡住/空补全
- `model/token.go` 的 `Update()` 用 `Select("...")` 显式列名白名单，**给表加列必须同步加进 Select**，否则前端保存不生效
- 上游前端表头排序是 `DataTableColumnHeader` 的 **升/降/重置 下拉菜单**（字符串 header 会被自动包装），不要"顺手改成点击即排序"
- `bun install --frozen-lockfile` 依赖 `web/bun.lock`：改了前端依赖必须同步提交 lock，否则构建层缓存失效或装不上

## 10. 速查

```bash
# 构建
DOCKER_BUILDKIT=0 docker build --network=host \
  --build-arg GOPROXY="https://goproxy.cn,direct" -t new-api-mine:<ver> .
# 类型检查 / lint（只在容器里）
DOCKER_BUILDKIT=0 docker build -f /tmp/tc.Dockerfile -t new-api-web-tc .
# 生产切版本
cd /media/shinco_git/<uuid>/new-api-deploy && cp -p docker-compose.yml docker-compose.yml.bak.$(date +%Y%m%d%H%M%S)
sudo docker-compose up -d new-api
# 观察
curl -s localhost:3000/api/status | grep -oE '"version":"[^"]*"|"theme":"[a-z]*"'
sudo docker logs --since 30m new-api 2>&1 | grep -c '\[ERR\]'
sudo docker logs --since 30m new-api 2>&1 | grep "| relay |" | awk -F" \\| " '{print $5}' | sort -u
```
