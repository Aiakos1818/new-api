# mine 分支自定义功能清单（rebase 验收表）

> 相对上游 `QuantumNous/new-api` 我们加了什么、落在哪些文件、下次 rebase 到上游时要重做什么。
> 上游基线：`origin/main = 9c293e8c0`（v1.0.0-rc.24+233，2026-09-21），本次随 `new-api-mine:1.9` 上线。

## 1. 时段倍率计费（按模型 × 时间段 × 星期 叠加倍率）

| 项 | 位置 |
|---|---|
| 配置存储 | option key `time_slot_pricing`，值 = `{ "模型名": [TimeSlot...] }`，`TimeSlot = {name, enabled, time_ranges:["09:00-18:00"], weekdays:[0-6], multiplier, timezone}` |
| 加载/解析 | `setting/ratio_setting/time_slot.go`（atomic 缓存 + `InvalidateTimeSlotCache()`，`model/option.go` 在加载与保存后调用） |
| 计费生效点 | `relay/helper/price.go`：`ModelPriceHelper` 中 **仅 `!usePrice`（按 token 计费）** 时取 `GetActiveTimeSlot()` 乘到预扣额度；`service/text_quota.go`：`PriceData.TimeSlotMultiplier` 参与结算倍率；`model/pricing.go`：只对 `QuotaType == 0` 的模型回传 `time_slot_multiplier` / `active_time_slot` 给前端 |
| 审计 | 日志 `other` 里写 `time_slot_multiplier` / `time_slot_name`（`service/text_quota.go`，`other.SetPublic(...)`） |
| 前端设置 | 系统设置 → 计费 → 模型价格 → 「时段倍率」标签页：`web/src/features/system-settings/models/{time-slot-utils.ts, time-slot-editor.tsx, time-slot-pricing-settings.tsx}`，经 `ratio-settings-card.tsx` 的 `time-slot` tab 挂载，保存走 `useUpdateOption('time_slot_pricing')`，支持可视化/JSON 双模式 |
| 前端展示 | 模型价格卡片/表格/详情：`web/src/features/pricing/lib/time-slot.ts` + `components/model-time-slot-badge.tsx`；日志页：`usage-logs/components/log-cost-display.tsx` 的 `Nx` 徽标 + `dialogs/details-dialog.tsx` 的「时段倍率」行 |

**rebase 要重做**：`price.go` / `text_quota.go` / `pricing.go` 的乘算点都是与上游计费逻辑交织的手工合并，每次上游改计费必须重新核对；`ratio-settings-card.tsx` 的 tab 结构（`RatioTabId` 联合类型 + `tabLabels` + 渲染分支）易变；`LogOtherData` 需要保留两个字段。

## 2. 令牌额度自动重置

| 项 | 位置 |
|---|---|
| 字段 | `tokens` 表：`quota_reset_period`(never/daily/weekly/monthly/custom)、`quota_reset_custom_seconds`、`quota_reset_value`、`last_reset_time`、`next_reset_time`(index) |
| 周期计算/落库 | `model/token.go`：`NormalizeTokenResetPeriod`、`CalcNextTokenResetTime`、`ResetDueTokens(limit)`（事务 + `FOR UPDATE` + 追赶过期周期 + 失效缓存） |
| 定时任务 | `service/token_reset_task.go`（1 分钟 tick），`main.go` 注册 `StartTokenQuotaResetTask()` |
| 缓存一致性 | 上游把写缓存改成了失效语义：必须用 `invalidateTokensCache(...)` / `invalidateTokenCacheForMutation(key)`，**不要再调已删除的 `cacheSetToken`** |
| 字段白名单 | `model/token.go` 的 `Update()` 用 `Select(...)` 显式列名，新增列必须同步加进去，否则前端保存无效 |
| 前端 | 令牌编辑抽屉「额度自动刷新」区块（`api-keys-mutate-drawer.tsx`）+ 表单字段（`lib/api-key-form.ts` 的 `quota_reset_period`/`quota_reset_custom_seconds`/`quota_reset_value_dollars`）+ 批量对话框 |

**rebase 要重做**：每次都要确认 `Select(...)` 列表、`api-keys-table`/`mutate-drawer`/`api-key-form` 三处是否被上游重写；`auto-group-form.test.ts` 的 `ApiKey` fixture 要补齐字段，否则 typecheck 失败。

## 3. 令牌消耗排行 / 趋势

| 项 | 位置 |
|---|---|
| 接口 | `GET /api/data/tokens`（`router/api-router.go`，AdminAuth）→ `controller/usedata.go:GetQuotaDatesByToken` → `model/usedata.go:GetQuotaDataGroupByToken` |
| 查询口径 | **直查 `logs` 表**（不是 `quota_data`）：`token_name`、按小时聚合、`type = LogTypeConsume`，因此上线前的历史数据也在；返回 `TokenQuotaData`（独立结构，未污染 `QuotaData`） |
| 前端 | 数据看板新标签 `tokens`：`web/src/features/dashboard/{section-registry.tsx, index.tsx(SECTION_META + LazyTokenCharts), api.ts, lib/charts.ts:processTokenChartData, types.ts:ProcessedTokenChartData, components/tokens/token-charts.tsx}` |
| 已修缺陷 | 排行图截断：容器高度按条目动态 `max(300, n*32+96)`；spec 增加 `padding: {right: 76}` 让末端数值不被裁 |

**rebase 要重做**：上游 `lib/charts.ts`/`lib/index.ts` 的导出是显式列表，要重新加 `processTokenChartData`；`section-registry` 与 `SECTION_META` 必须同时加 `tokens`，否则 `Record<DashboardSectionId,...>` 类型报错。

## 4. 令牌批量运维

| 项 | 位置 |
|---|---|
| 接口 | `POST /api/token/batch/model-limits` → `model/token.go:BatchUpdateTokenModelLimits`（事务 + 失效缓存）；设额度/自动刷新复用 `PUT /api/token/`（前端逐个提交，非批量接口） |
| 前端 | `web/src/features/keys/components/data-table-bulk-actions.tsx` 三个按钮 + `dialogs/{set-quota-dialog,batch-auto-refresh-dialog,batch-set-model-limits-dialog}.tsx`（模型名/额度走 `getUserModels`、`updateApiKey`） |

**rebase 要重做**：`data-table-bulk-actions.tsx` 上游改动频繁（tooltip 从 `asChild` 改成 `render={...}`），复制按钮/删除按钮的写法要跟上游保持一致。

## 5. 令牌列表服务端排序

| 项 | 位置 |
|---|---|
| 后端 | `controller/token.go` 的 `GetAllTokens`/`SearchTokens` 读 `sort_field`/`sort_order`；`model/token.go` 的 `supportedSortFields` 白名单：`id,name,status,remain_quota,used_quota,created_time,expired_time` + `buildSortOrder` |
| 前端 | `web/src/features/keys/api.ts`：`getApiKeys`/`searchApiKeys` 必须用 `URLSearchParams` 拼 `sort_field/sort_order`（**踩坑：原先手写 `?p=&size=`，参数被吞掉导致排序点了没反应**）；`api-keys-table.tsx`：`sorting` state + `API_KEY_SORTABLE_COLUMNS` + `manualSorting`；新增「已用额度」列 |

**rebase 要重做**：上游表头是 `DataTableColumnHeader`（字符串 header 自动包），点击是 **升/降/重置 下拉菜单**，不是直接切换——别把它当 bug 改回去。

## 6. 前端本地化补的 key

`web/src/i18n/locales/{en,zh}.json` 的 `translation` 子对象里共约 54 条新增（时段倍率、批量对话框、令牌排行、排序等）。改 JSON 必须走"在最后一个 `  }` 前插入 + `json.load` 校验"的流程（见 `build-notes.md` §6）。

## 7. 每次 rebase / 升级后的验收清单

```bash
# 编译 + 类型检查（两者都要，build 不查类型）
DOCKER_BUILDKIT=0 docker build -f /tmp/tc.Dockerfile -t new-api-web-tc .
DOCKER_BUILDKIT=0 docker build --network=host --build-arg GOPROXY="https://goproxy.cn,direct" -t new-api-mine:<ver> .

# 起服务后：自定义后端在跑
docker logs new-api 2>&1 | grep -E "token quota reset task started|New API v"

# 路由仍在（期望 401 而不是 404）
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/api/data/tokens?start_timestamp=1\&end_timestamp=2
curl -s -o /dev/null -w "%{http_code}\n" -X POST -H 'Content-Type: application/json' -d '{"ids":[1],"model_limits_enabled":true,"model_limits":"x"}' localhost:3000/api/token/batch/model-limits
curl -s -o /dev/null -w "%{http_code}\n" "localhost:3000/api/token/?p=1&size=10&sort_field=used_quota&sort_order=desc"

# 时段倍率配置仍在（option 未被上游清掉）
docker exec postgres psql -U root -d new-api -Atc "select key,left(value,60) from options where key in ('time_slot_pricing','theme.frontend')"

# 前端 bundle 含自定义 UI（字符串检索）
docker exec new-api sh -c "grep -ac 'Time slot pricing' /new-api; grep -ac 'used_quota' /new-api"
```

## 8. 已知副作用（升级/回退时要知道）

- **1.9 启动会跑 `MigrateRetiredFrontendOptions`**：主题选项 `theme`(classic) → `theme.frontend`(default)。回退到 1.8 后界面会变成新版，恢复：`update options set value='classic' where key='theme.frontend'`（等约 60s 的 option 同步，无需重启）
- 1.9 已无 classic 前端；我们放弃了对 `web/classic` 的全部自定义
- `RELAY_RESPONSE_HEADER_TIMEOUT=120`、`RELAY_IDLE_CONN_TIMEOUT=30` 只有 1.9+ 认识（1.8 会忽略），配合上游新增的 `ReplayableBody` 一起构成"连接黑洞不再挂死十几分钟"的兜底
