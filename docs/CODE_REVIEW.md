# TorrentWarden 代码审查报告

- **审查日期**：2026-11-30
- **审查范围**：`backend/src`（入口、鉴权、路由、控制器、服务层、两个下载器客户端、模型、工具），`frontend/src`（api / stores / utils / views / 关键组件），现有测试与部署配置
- **审查对象**：整体代码（非单一 diff），聚焦「能描述触发条件与后果」的真实风险
- **基线**：后端 51/51、前端 29/29、`npm run lint` 0 错误
- **工作区**：`backend/src/app.js` 有未提交改动，`release-packages/` 未跟踪。本次审查**未修改任何源码**，验证材料已放入系统临时目录并在结束后清理。

---

## 一、结论摘要

确认 **7 项高优先级**、**10 组中优先级**问题，另有若干低风险与设计取舍。**P0（H1 / H2）、P1（H3–H7、M1）与 P2（M2–M10）均已修复并补回归测试**，详见第九、十、十一节；P3 仍待处理。最高优先级的两个问题已被隔离复现坐实：

1. **Transmission 的文件优先级 / 是否下载写入完全静默失效**（下发了 RPC 规范中不存在的参数）。
2. **`deleteData` 使用 `!!` 转换，字符串 `"false"` 会连带删除磁盘上的下载文件**（不可逆）。

同时**排除 3 项误报**（见第四节），其中最关键的一条：「导出配置+数据再导入静默假成功」经真实 HTTP 复现证明不成立。

现场那处未提交的 `app.js` 缓存头修复经实测**正确有效**，建议纳入下次提交。

---

## 二、验证方法与证据

| # | 验证项 | 方法 | 结果 |
|---|---|---|---|
| 1 | 基线 | `npm test`（根）+ `npm run lint` | 后端 51/51、前端 29/29、lint 0 错误 |
| 2 | 缓存头修复 | 临时后端 3101 + `curl -D -` 请求 `/`、`/index.html`、SPA 回退、静态资源 | 入口 HTML 与 SPA 回退均返回 `Cache-Control: no-store`；`/assets/*` 仍为 `public, max-age=0` + ETag。修复有效，静态资源版本化未受影响 |
| 3 | 导出数据再导入 | 隔离后端 3102（`NAVIGATION_FILE` / `ICON_DIR` 指向临时目录），POST 导出对象 | `matched=0, added=1, total=2`，`config` 中的站点被正确导入；对照 POST 数组 `added=1`。**原推断为误报** |
| 4 | Transmission 文件写入 | 隔离脚本 mock `rpc` 捕获调用序列 | `torrent-set` 实际下发 `{ids, files:[{priority:1,wanted:true}]}`，官方参数表无 `files` |
| 5 | `deleteData` 类型 | 隔离脚本 mock `qb.request` 捕获请求体 | `"false"` → `hashes=HASH&deleteFiles=true` |

隔离复现均为只读 / mock，未对项目源码、项目配置文件或真实下载器产生写入。

---

## 三、发现清单

证据标签：**[实证]** 已运行复现；**[静态确认]** 代码与调用链确定；**[需运行时验证]** 依赖并发时序或浏览器行为。

### 高优先级

#### H1 [实证] Transmission 文件优先级 / wanted 写入静默失效
- **位置**：`backend/src/clients/TransmissionClient.js:194-229`（尤其 `:228`）；服务层 `torrent.service.js:216-257`
- **触发**：任意 Transmission 实例调用 `setFilePriority` / `setFileWanted` / `setFilesOptions`（对应 3 个 API）
- **错误行为**：把 `torrent-get` 的只读字段 `files` 当作 `torrent-set` 的写入参数下发 `{ids:[hash], files:[{priority,wanted}]}`。Transmission 官方 `torrent-set` 写参数是 `files-wanted` / `files-unwanted` / `priority-low` / `priority-normal` / `priority-high`（**文件索引数组**），没有 `files`
- **影响**：所有「设置文件优先级 / 取消或挑选下载文件」操作不生效，而服务层仍返回 `{ok:true}`、前端提示操作成功，无任何报错线索
- **证据**：隔离复现捕获的 RPC 调用序列；对比本文件 `:117-120` 中 `files` 是作为 `torrent-get` 的 `fields` 读取的；`backend/tests` 无 Transmission 文件写入用例
- **建议**：按目标值分组构造索引数组，一次 RPC 提交；补一条断言真实参数名的回归测试
- **限制**：未对真实客户端做写验证（避免外部副作用），但参数名错误确定

#### H2 [实证] `!!deleteData` 使非布尔值触发删除本地文件
- **位置**：`backend/src/services/torrent.service.js:189-193`（`client.action(action, hashes, !!deleteData)`）
- **触发**：`POST /api/instances/:id/torrents/action` 传 `deleteData: "false"` / `"0"` / `1` 等 truthy 非布尔值
- **错误行为**：`!!"false" === true` → qB 收到 `deleteFiles=true`（`QBittorrentClient.js:335`），Transmission 收到 `delete-local-data=true`。同文件 `setFileWanted:229` 已有 `typeof wanted !== 'boolean'` 校验，此处遗漏
- **影响**：删除种子时连带删除磁盘文件，不可逆
- **证据**：隔离复现请求体 `hashes=HASH&deleteFiles=true`
- **建议**：改为 `deleteData === true`，或对非布尔值返回 400；前端正常 UI 传 boolean，触发需非标准客户端 / curl 直调

#### H3 [静态确认] 切换实例时旧响应无条件覆盖新视图
- **位置**：`frontend/src/stores/torrents.js:267-269, 288, 322`；`components/client/SideNavFilter.vue:191-192`；`api/http.js:30`
- **触发**：实例 A 请求在途时切到 B 或「全部实例」，A 的响应晚于 B 返回
- **错误行为**：`_doFetchTorrents` 与 `_mergeIncremental` 写 `this.list` / `currentViewKey` 前不校验归属；`_pendingRequests` 按 `instanceId` 隔离，A/B 可并行；全库无 `AbortController`，`http.js` 的 `axios.isCancel` 分支是死代码
- **影响**：`currentId=B` 但列表是 A 的数据，选中项被错误列表过滤，后续批量操作基于错误目标；轮询再次触发视图切换分支，反复错位
- **证据**：项目内已有正确范式 `composables/useAsyncLoad.js:49-72`（`requestSeq`）、`views/CrossSeedPage.vue:107-134`（`loadSeq`+`disposed`），说明该模式已被识别但未用于主列表
- **建议**：写回前校验 `currentViewKey` / `instancesStore.currentId`；引入全局 `requestSeq` + `AbortSignal`，切换/卸载时 abort

#### H4 [静态确认] 批量动作部分成功无汇总
- **位置**：`frontend/src/stores/torrents.js:443-500, 503-530`；`components/client/ClientToolbar.vue:357-389`
- **触发**：选中 >100 个种子执行删除（尤其 `deleteData=true`）或启停，其中一批失败
- **错误行为**：`aborted=true` 只阻止新批次派发，在途 worker 的写请求继续生效；`Promise.all` 首个 reject 即返回，`ElMessage.success` 被跳过，且无「成功 N 批 / 失败 M 批」汇总；组件 catch 吞掉错误；乐观更新 + `fetchTorrents(...).catch(()=>{})` 时本地状态可能与下载器长期不一致
- **影响**：用户不知道部分种子（及本地文件）已被永久删除，无法针对性重试
- **证据**：项目内 `composables/useScopedTorrentAction.js:73-89` 已用 `Promise.allSettled` 做成功/失败汇总，普通批量路径未采用
- **建议**：改用 `Promise.allSettled` 汇总批次数；记录成功清单供重试；刷新失败不得静默吞掉

#### H5 [静态确认] `getByHashes` 从 30 秒缓存快照过滤，TTL 内新增种子丢失
- **位置**：`backend/src/services/aggregate.service.js:291-310`（`:298-301`）、`:74-103`；`clients/QBittorrentClient.js:93-115`；`utils/config.js:9`（`fullTorrents: 30000`）
- **触发**：缓存填充后 30s 内，下载器侧新增种子或状态变化，前端随后走增量同步
- **错误行为**：`getSyncMainData` 只取 `Object.keys(data.torrents)` 丢掉 qB 自带的字段对象；前端拿到 hash 后调 `by-hashes`，后端从 `getFullTorrentsWithCache` 的旧快照过滤，新 hash 不在其中 → 返回空；而 `this.rid` 已推进，该 hash 不会再出现在后续增量中
- **影响**：列表长时间看不到新增/变化，最长需等前端 5 分钟全量兜底；删除因有 `removed` 数组反而正常，形成「只丢新增不丢删除」的不对称
- **建议**：`by-hashes` 对变化 hash 直连客户端实时查询，或让增量响应直接携带 `maindata.torrents` 的字段对象，消除「游标 + 快照」双状态

#### H6 [静态确认] 所有种子写操作成功后不失效聚合缓存
- **位置**：`backend/src/services/torrent.service.js` 全文；`aggregate.service.js:452`
- **证据**：全项目 `invalidateInstanceCache` 仅在 `instance.service.js:174,189`（实例配置变更）调用，`config.controller.js:40` 调用 `invalidateAllCache`；`torrent.service.js` 无任何调用
- **影响**：添加/删除/移动/限速/标签/分类/替换 Tracker 后，仪表盘统计（10-60s TTL）、辅种列表、导航站点统计仍显示旧数据
- **建议**：写方法成功返回前统一失效对应实例缓存；并把全局 `cacheGeneration` 改为 per-instance generation（见 M5）

#### H7 [静态确认] `createCategory` 绕过保存路径白名单
- **位置**：`backend/src/services/torrent.service.js:310-316`
- **证据**：`isValidSavePath` 全项目仅 2 处调用（`:205` addTorrent、`:283` moveTorrents）；`createCategory` 只校验 `if (!name)`，`savePath` 原样下发给 qB
- **影响**：即使配置 `ALLOWED_SAVE_ROOTS`，仍可把分类保存路径设为含 `..` 或白名单外目录，后续添加到该分类的种子写入该目录；`name` 也未校验类型/长度
- **建议**：复用 `isValidSavePath(savePath)`；校验 `name` 为字符串并限长

### 中优先级（同类已合并）

| 编号 | 位置 | 触发与影响 | 建议 |
|---|---|---|---|
| **M1** [静态确认] | `aggregate.service.js:293-310`；`tests/services.test.js:266-269` | `getByHashes` 的 `items.map` 无 try/catch（对比 `getAllTorrents` 返回 `errors`），任一实例故障令整个 `by-hashes` 500，前端回退全量形成请求放大；**测试把 `/status code 500/` 固化为预期** | 每 item 独立 try/catch 返回部分数据 + `errors`；修正测试预期 |
| **M2** [静态确认] | `QBittorrentClient.js:117-125` | 版本探测失败时 `.catch(() => PRIORITY_MAPS.v5)` 返回 resolved 值并永久缓存，4.x 客户端会用 v5 数值（normal=6 在 4.x 是「最高」、high=7 是「混合」）写坏文件优先级；注释「4.x 是 5.x 子集」与映射表矛盾，且不自愈 | catch 中重置 `priorityMapPromise` 并抛错/退回保守映射；修正注释 |
| **M3** [静态确认] | `QBittorrentClient.js:375-381, 429-438, 456-482, 500-523` | 多步写缺补偿/幂等：`setTags` 实为 `addTags`（无法清空标签、逗号被拆、与 Transmission 替换语义不一致）；`replaceTrackers` 先删后加，第二步失败会让种子失去 tracker；`renameCategory`/`renameTag` 任一步失败留脏数据，重试因同名冲突卡死 | 差集 addTags+removeTags 并禁逗号；先加后删或用 `editTracker`；失败信息带已完成步骤 |
| **M4** [静态确认] | `utils/concurrency.js:15-30` | `Promise.all` 首个 reject 即返回，`aborted` 只挡新任务派发，在途写继续生效 → 部分成功 + 报告失败 + 重试重复写 | `Promise.allSettled` 收尾并返回 `{succeeded, failed}` |
| **M5** [静态确认] | `aggregate.service.js:10, 87, 321, 452-467` | 全局单值 `cacheGeneration`：任一实例失效会丢弃所有实例在途刷新结果；`invalidateInstanceCache` 未像 crossSeed 那样重置 `instancesRefreshing` / `instancesRefreshPromise`，失效后首个 `getSummary` 跳过刷新直接返回旧统计 | per-instance generation；失效时显式重置 summary 两个刷新标志 |
| **M6** [需运行时验证] | `QBittorrentClient.js:72-76`；`TransmissionClient.js:72-75` | 并发 401/409 会话刷新竞态：每个 401 无条件 `this.cookie=null`，迟到的 401 会清空刚登录的新 cookie；403 也被当作会话过期；每个 409 无条件覆盖 `sessionId` 且重试 `retry=false` 不再自纠 | 用「发出请求时的会话代次」比对，仅相同才刷新；403 单独处理 |
| **M7** [静态确认] | `navigation.service.js:93-105`；`aggregate.service.js:105-157`；`ClientToolbar.vue:280`、`ClientPanel.vue:72`；`NavigationPage.vue:94-103` | 失败被静默伪装：所有实例不可达时导航统计仍 `clear()` 并写全 0 + `updatedAt`；聚合刷新把失败实例 `filter` 掉且无 `error` 标记；前端 store 吞错后组件无条件弹「刷新成功」；导航加载失败清空列表显示「暂无数据」（对比 `CrossSeedPage.vue` 用 `loadError` 区分） | 保留旧缓存 + `partial`/`error` 标记；组件按 store 返回值决定提示 |
| **M8** [静态确认] | `NavigationPage.vue:156-158`；`NavigationImportDialog.vue:56-93`；`api/*.js`；`NavigationFormDialog.vue:99-111` | URL 只校验「scheme + `//`」无 http/https 白名单 → 任意协议开放跳转（**非 DOM XSS**，全库无 `v-html`/`innerHTML`，外链均带 `noopener noreferrer`）；导入无二次确认/预览/回滚、文件无大小上限；路径段未统一 `encodeURIComponent`（同文件分类/标签已编码）；域名 validator 只校验非空 | `new URL()` + 协议白名单；导入预览确认 + 5MB 限制；统一编码 |
| **M9** [静态确认] | `utils/crypto.js:41-52, 94-96`；`models/instance.model.js:43-52, 75-76` | `data/` 不可写且未设 `APP_SECRET` 时，写密钥失败仅 warn 后继续启动，用内存临时密钥加密所有新密码 → 重启后 `decrypt` 抛错、`loadInstances()` 抛错、服务拒绝启动；旧 `enc:` 格式损坏时静默返回密文原文，排查无「凭据损坏」线索 | 写密钥失败 fail-fast；旧格式与 `enc2:` 一致抛明确错误 |
| **M10** [静态确认 / 部分需验证] | `url-guard.js:103-111`；`torrent.service.js:292-301`；`QBittorrentClient.js:93-115`；`aggregate.service.js:434`；`http.js:4-37` | `validateTorrentLinks` 未接 `assertPublicTarget`（种子 http 链接可指向内网/元数据，但下载器本就在内网，影响有限）；`oldTracker` 完全未校验、`newTracker` 含 CR/LF 会向 Transmission `tracker_list` / qB `urls` 注入额外 tracker；`syncQueue` 无界串行队列；`getCrossSeed` 搜索在种子缺 `name` 时抛 TypeError → 500；http 拦截器无 401/网络错误分支、按消息文本去重、`isCancel` 死代码 | 接入 `assertPublicTarget` 并给 `allowPrivate` 开关；tracker 做 URL + CRLF 校验；队列设上限；`String(seed.name || '')`；拦截器按状态码分支 |

### 低风险 / 设计取舍

- `utils/navigation-export.js:43-53`：`downloadJson` 在 `link.click()` 后同步 `revokeObjectURL`（部分浏览器可能下载失败，未实测）；`NavigationPage.vue` 无条件弹「已导出」。
- `navigation-export.js:29`：数组分支不过滤 `null` 元素，`toConfigItem(null)` 抛 TypeError，点击导出无反馈。
- 移动 / 替换 Tracker 对话框作用范围选「全部种子」时无二次确认（对比 `ClientToolbar.vue` 对 >500 项设了确认阈值）。
- `stores/instances.js:153-168`：`setDefaultView` 先改本地状态与 localStorage 再 await 后端，且吞掉后端错误，刷新后 UI 与后端持续不一致。
- 页面卸载后异步写回全局 store（`ClientPage.vue:124-137`、`useAsyncLoad.js:69-84`），单独影响有限但会放大 H3。

---

## 四、已排除的误报（重要）

1. **「导出配置+数据再导入静默假成功」不成立**。`backend/src/controllers/navigation.controller.js:78-85` 的 `extractImportItems` 已支持 `config` / `items` / `data` / `navigation` 包装对象，`:87-105` 的 `validateImportItems` 有完整字段校验。隔离后端 HTTP 实测：POST 导出对象返回 `matched=0, added=1, total=2`，`config` 中的站点被正确导入；前端透传对象不会导致空导入。
2. **「导入畸形 payload 导致后端 500」不成立**。`validateImportItems` 会先拦截 `null`、非对象元素、字段类型错误。
3. **传统 DOM XSS / 外链 `rel` 缺失未发现风险**。全库无 `v-html` / `innerHTML` / `dangerouslyUseHTMLString` / `eval`，导航字段均为 `{{ }}` 插值，图标路径经 `encodeURIComponent`，所有 `target="_blank"` 均配 `rel="noopener noreferrer"`。真实问题是 M8 的协议白名单缺失（开放跳转），不是 XSS。

---

## 五、测试覆盖缺口

| 未覆盖行为 | 现状 |
|---|---|
| `http.js` 拦截器全部逻辑 | 0 覆盖；`api-torrents.test.js` / `navigation-export.test.js` 将其 `vi.mock` 掉 |
| 所有 `.vue` 组件 | 0 个组件测试；URL 白名单、导入确认、假「刷新成功」、卸载写回均无防护网 |
| Transmission 文件写入真实 RPC 参数 | 无测试用例（H1 直接漏过） |
| 写操作 → 聚合缓存失效联动 | 无；`services.test.js` 只测手动 `invalidateAllCache` |
| 30s TTL 窗口内 `getByHashes` 查新 hash | `services.test.js:16` 把 TTL 设为 20ms 掩盖窗口，`:258-265` 只查已缓存 hash |
| 两个增量接口交错消费同一 rid、并发 401/409 | 分别测串行路径，无交错用例 |
| 版本探测失败兜底、`cacheGeneration` 并发失效 | 无 |
| `getSummary` 全失败 / 部分失败、`navigation.service.js` | 只测了 `getCrossSeed` 全失败；service 无测试 |
| 批量动作中间批次失败、多步分类/标签改名失败 | 全部模拟全成功 |
| `deleteData` 非布尔、`oldTracker` 非字符串、`setTags` 空数组/逗号 | 无 |
| `crypto` 密钥文件读写分支 | 一律用 `APP_SECRET` 绕过 |

另有一处**缺陷曾被测试固化**：`services.test.js:266-269` 把 `getByHashes` 单实例故障导致的 500 断言为预期（M1）。**P1 已修正该预期**，改为断言「返回其它实例的部分数据 + errors」。

P0 / P1 修复后，以下缺口已补上回归测试：Transmission 文件写入真实 RPC 参数、写操作 → 聚合缓存失效联动、TTL 窗口内 `getByHashes` 查新 hash、单实例故障隔离、`deleteData` 非布尔、`createCategory` 路径/名称校验、前端切换视图竞态与批量部分失败。

P2 修复后进一步补上：版本探测失败兜底与自愈、多步写（标签差集 / 先加后删 / 失败步骤）、`mapWithConcurrencySettled` 明细、per-instance 代次失效、并发 401/409 会话竞态、增量同步队列上限、`getSummary` / 导航统计的失败标记、辅种搜索 `name` 缺失、tracker URL 与出站链接注入、旧 `enc:` 格式损坏、路径段编码、外链协议白名单，以及 **`http.js` 拦截器（从 0 覆盖到 6 个用例）**。所有 `.vue` 组件仍无组件级测试，模板正确性由 `vite build` 编译验证。

---

## 六、修复优先级建议

- **P0（立即）**：H1、H2 —— 功能完全失效 / 不可逆数据丢失，且改动小、可加回归测试。
- **P1（本迭代）**：H3、H4、H5、H6、H7、M1 —— 数据错乱、误操作、状态不一致，影响日常使用。**✅ 已修复，见第十节**。
- **P2**：M2–M10 —— 边界与健壮性。**✅ 已修复，见第十一节**。
- **P3**：低风险与设计取舍（导入预览、二次确认、卸载 abort 等）。

---

## 七、盲点与限制

- 未对真实 qBittorrent / Transmission 执行写操作验证（避免对用户下载器产生外部副作用）；M6 的并发竞态、M10 中部分结论仍缺运行时证据。
- 未做浏览器端交互实测（缓存头除外）；前端组件 0 测试，UI 行为结论来自代码与调用链。
- 部署层 `ALLOWED_ORIGINS` / `AUTH_USER` / `AUTH_PASS` / `ALLOWED_SAVE_ROOTS` 的实际取值未纳入评估；`auth.js:32` 显示认证默认关闭，H7 / M10 的实际暴露面取决于部署方式。
- 未做依赖 CVE 扫描（可后续 `npm audit`）。
- 「未发现明确问题」不等于证明安全；以上结论仅覆盖本次审查范围。

---

## 八、现场改动说明

- `backend/src/app.js`（未提交）：为 `express.static` 的 `index.html` 与 SPA 回退响应加 `Cache-Control: no-store`，避免发版后浏览器继续引用旧版静态资源。**实测有效**（见二.2），建议随下次提交一并纳入。
- `release-packages/`（未跟踪）：发布产物，审查未触碰。

---

## 九、P0 修复记录（2026-11-30）

用户确认后落地 H1 / H2，均为**源码修改 + 回归测试**，未改动其余发现。

### H1 已修复
- `backend/src/clients/TransmissionClient.js`：`setFilesOptions` 的 `torrent-set` 写入改为官方索引数组参数 `files-wanted` / `files-unwanted` / `priority-low` / `priority-normal` / `priority-high`，不再下发 `torrent-get` 的只读字段 `files`。
- 依据：Transmission 4.0.6 rpc-spec §3.2 参数表（旧协议 kebab-case，4.1+ 仍兼容该写法）；规范明确「空数组代表所有文件」，因此只下发非空分组；越界索引跳过且不发写请求。
- 保持原有语义：`skip` 仅取消下载并保持原优先级；重新选择优先级恢复下载；只改 `wanted` 不重写优先级。

### H2 已修复
- `backend/src/services/torrent.service.js`：`performAction` 对 `deleteData` 做严格校验，仅布尔值 / `undefined` / `null` 可用；非布尔值抛 400「deleteData 必须是布尔值」，并在 `withClient` 之前拦截，不会到达下载器。下发时改为 `deleteData === true`。

### 新增回归测试（2 个，均通过）
- `backend/tests/clients.test.js`：「Transmission: 文件优先级/wanted 写入使用官方索引数组参数」——本地 HTTP mock 捕获 `torrent-set` 参数，断言无 `files` 字段、无空数组分组、混合批量（skip / high / normal）分组正确、只改 `wanted` 不重写优先级、越界索引不发请求，并通过 `getFiles` 回读验证状态落库。
- `backend/tests/services.test.js`：「torrentService: deleteData 只接受布尔值，不会误删本地文件」——断言布尔 `false` / `true` 分别下发 `deleteFiles=false` / `deleteFiles=true`，`undefined` / `null` 视为不删除，6 类非布尔值一律 400 且不产生删除请求。

### 验证结果
- 后端 **53/53**（原 51 + 新增 2）、前端 **29/29**、`npm run lint` 0 错误。
- 独立复现（修复后）：`torrent-set` 实际下发 `{"ids":["HASH"],"files-wanted":[1,2],"files-unwanted":[0],"priority-normal":[2],"priority-high":[1]}`，无 `files`、无空数组；`deleteData="false"` / `"0"` / `1` 均返回 400，布尔值与 `undefined` 通过类型校验。
- **未对真实 qBittorrent / Transmission 执行写验证**（避免对用户下载器产生外部副作用，且当前实例已清空测试种子）。H1 的参数名依据官方文档与项目现有旧协议调用风格，建议在真实 Transmission 实例上手动确认一次「设置文件优先级 / 取消下载」是否生效。

### 本次改动文件（未提交）
- `backend/src/clients/TransmissionClient.js`
- `backend/src/services/torrent.service.js`
- `backend/tests/clients.test.js`
- `backend/tests/services.test.js`
- `docs/CODE_REVIEW.md`（本记录）
- 现场原有的 `backend/src/app.js` 缓存头修复与 `release-packages/` 保持原状，未一并提交。

---

## 十、P1 修复记录（2026-11-30）

用户确认后一次性落地 **H3、H4、H5、H6、H7、M1**。其中 by-hashes 是前后端联动的契约变更，已同步更新两侧测试。

### H5 / M1：by-hashes 实时取数 + 单实例故障隔离
- `backend/src/clients/QBittorrentClient.js` / `TransmissionClient.js`：新增 `getTorrentsByHashes(hashes)`，分别走 qB `/api/v2/torrents/info?hashes=a|b` 与 Transmission `torrent-get { ids: hashes, fields }`；Transmission 的全量字段表抽为模块常量供两条路径复用。
- `backend/src/services/aggregate.service.js`：`getByHashes` 不再从 `getFullTorrentsWithCache` 的 30s 快照过滤，改为**直连下载器实时查询**，TTL 内新增种子不再丢失；hash 大小写统一小写匹配；每个 item 独立 try/catch，返回 `{ torrents, errors }` 而不是整体 500。超过 200 个 hash 时退化为实时全量拉取（避免 qB 的 GET 请求行超长）。
- `backend/src/controllers/aggregate.controller.js`、`frontend/src/api/torrents.js`、`frontend/src/stores/torrents.js`：契约同步改为 `{ torrents, errors }`；前端兼容旧数组形态，并对 `errors` 提示「按哈希查询失败，已保留旧数据」。
- **M1 的固化缺陷已修正**：原测试把 `/status code 500/` 断言为预期，现改为断言部分数据 + errors。

### H6：写操作成功后失效聚合缓存
- `backend/src/services/torrent.service.js`：新增 `withClientWrite`，**15 个写方法**（动作、添加、文件优先级/wanted/批量、标签、限速、移动、替换 Tracker、分类/标签增删改）成功后统一调 `aggregateService.invalidateInstanceCache(instanceId)`；读方法不失效。
- `backend/src/services/aggregate.service.js`：`invalidateInstanceCache` 配套释放 `instancesRefreshing` / `trackerRefreshing` 及其 Promise、重置退避时间。否则写操作后的首个 `getSummary` 会卡在「仍在刷新」直接返回旧统计，H6 形同无效（原 M5 后半段）。

### H7：createCategory 路径与名称校验
- `backend/src/services/torrent.service.js`：`createCategory` 复用 `isValidSavePath`（拒绝 `..`、CRLF、`\0`、白名单外目录）并校验 `savePath` 类型；新增 `validateName` 统一校验分类/标签名的类型、长度（≤100）与控制字符。非法参数在到达下载器前返回 400。

### H3：切换实例时旧响应覆盖新视图
- `frontend/src/stores/torrents.js`：新增全局 `_loadSeq` 与 `AbortController`；切换视图时 abort 其它视图的在途请求；`_doFetchTorrents` / `_mergeIncremental` 写回 `list`、`currentViewKey`、选中状态前统一走 `_isStale(seq, signal, instanceId)` 三重校验；过期响应只写入按实例隔离的 `cache`，不污染当前视图；loading 标志仅由最新请求复位。
- `frontend/src/api/torrents.js`：5 个列表/增量接口用 rest 参数支持可选 axios config（AbortSignal），不传 signal 时调用契约不变。

### H4：批量动作部分成功汇总
- `frontend/src/stores/torrents.js`：`_executeActionInBatches` 改用 `Promise.allSettled`，worker 记录每批成功/失败而不再抛出（避免首个 reject 让在途结果无人统计）；`executeAction` 汇总所有实例批次，按结果弹「成功 / 部分成功（含失败批次数与种子数）/ 全部失败」，返回 `{ total, succeeded, failed, failedKeys, refreshed }`；部分失败只保留失败项选中供精准重试；刷新失败明确提示「请手动刷新」而不再静默吞掉。

### 新增回归测试（后端 5 + 前端 3）
- 后端 `services.test.js`：by-hashes 单实例故障返回部分数据 + errors、TTL 内新增种子实时可见（含大批量退化）、createCategory 白名单/名称校验、15 个写方法全部触发缓存失效、在途刷新被打断后统计仍能刷新、非法参数不下发到下载器。
- 前端 `torrents-store.test.js`：切换实例后迟到响应不覆盖新视图（并断言旧请求 signal 已 abort）、by-hashes 返回 errors 时保留旧数据、101 个种子分 2 批且第二批失败时的汇总/失败项选中/刷新。
- 原有断言随契约更新：5 处 api 调用参数断言加入 `signal`、动作失败断言改为校验 `actionSummary`。

### 验证结果
- 后端 **58/58**（原 53 + 5）、前端 **32/32**（原 29 + 3）、`npm run lint` **0 错误**。
- 隔离后端 HTTP 端到端复现（临时目录 + mock qB / 故障实例，结束后清理）：
  - `POST /api/torrents/all/by-hashes` → **200**，返回 `{ torrents: 1, errors: 1 }`，故障实例 ID 正确上报；mock 收到 `hashes=<H1>` 实时查询。
  - `POST /api/instances/:id/categories` 带 `savePath:"/etc/evil"` → **400**「保存路径不合法或不在允许的根目录内」，下载器未收到 createCategory 请求。
  - `POST .../torrents/action` 后再取 `/api/aggregate/summary` → `transfer/info` 请求数 **1 → 2**，证明写操作确实让统计缓存失效并立即重刷。
- 未对真实 qBittorrent / Transmission 执行写验证；H5 的按哈希查询参数依据 qB WebUI API 与 Transmission rpc-spec（项目内 `getFiles` 已用 `ids: [hash]`）。建议在有种子的真实实例上手动确认一次增量刷新能立即看到新增种子。

### 本次改动文件（未提交）
- 后端：`clients/QBittorrentClient.js`、`clients/TransmissionClient.js`、`services/aggregate.service.js`、`services/torrent.service.js`、`controllers/aggregate.controller.js`、`tests/services.test.js`
- 前端：`api/torrents.js`、`stores/torrents.js`、`tests/torrents-store.test.js`
- 报告：`docs/CODE_REVIEW.md`
- 现场原有的 `backend/src/app.js` 缓存头修复、`backend/tests/clients.test.js`（P0 改动）、`release-packages/` 保持原状，均未提交。

---

## 十一、P2 修复记录（2026-12-07，续做）

用户确认后一次性落地 **M2–M10 共 9 组边界 / 健壮性问题**，跨后端 9 个源文件、前端 9 个源文件、4 个既有测试文件 + 1 个新增测试文件。全部为源码修改 + 回归测试，未改动 P0/P1 结论，未提交 / 未推送。

### M2：版本探测失败不再猜映射、写坏 4.x 优先级
- `clients/QBittorrentClient.js`：修正 `PRIORITY_MAPS` 注释（4.x 与 5.x 数值**不互为子集**：4.x normal=2/high=6，5.x normal=6/high=7）。
- `getPriorityMap()` 探测失败时**重置 `priorityMapPromise`**（网络抖动后可自愈）并抛明确错误，写路径据此拒绝写入；旧实现 `.catch(() => PRIORITY_MAPS.v5)` 会把失败结果永久缓存，4.x 客户端把 6 解读成「最高」、7 解读成「混合」。
- 新增 `SAFE_READ_PRIORITY_MAP` 仅供 `getFiles()` 只读降级：只把 0 判为 `skip`，其余一律 `normal`，不猜 high/low，保证探测失败时文件列表仍可见。

### M3：多步写带进度、按差集替换
- 新增 `runSteps(steps)`：任一步失败时抛错携带 `completedSteps` / `failedStep`，错误信息写明「已完成：…；失败步骤：…」。
- `setTags` 由「只 addTags」改为**差集替换**：先读当前标签，先 add 后 remove，支持清空全部标签；拒绝逗号、CRLF、NUL（qB 用逗号分隔标签，CRLF 会注入额外标签/参数）。与 Transmission 的 `labels` 替换语义对齐。
- `replaceTrackers` 由「先删后加」改为**先加后删**：第二步失败时种子仍保留新旧 tracker，而不是彻底失去 tracker。
- `renameCategory` / `renameTag` 的写步骤统一走 `runSteps`，重试时不再因同名冲突陷入无提示的死锁。

### M4：批量写部分成功有明细
- `utils/concurrency.js` 新增 `mapWithConcurrencySettled(items, mapper, concurrency)`，等待所有在途任务收尾后返回 `{ results, succeeded, failed }`；`mapWithConcurrency` 改为基于它，失败时错误对象携带 `succeeded` / `failed` / `partialResults`。
- `TransmissionClient.replaceTrackers` / `applyTagChange` 两个真实批量写改用 settled 变体，部分失败时抛带成功 / 失败计数的明确错误（`status: 502`），上层不再误判「整批失败」而盲目重试造成重复写。
- 修 `getSyncMainData` 队列深度释放时序：深度递减并入返回给调用方的 promise，避免 `await` 完成后仍看到虚高深度。

### M5：per-instance 缓存代次
- `aggregate.service.js` 把全局单值 `cacheGeneration` 拆为 `instanceGenerations: Map`（供 `getFullTorrentsWithCache`）与 `aggregateGeneration`（供 summary / crossSeed 这类横跨所有实例的全局视图）。
- `invalidateInstanceCache(id)` 只 bump 本实例代次，其它实例在途的全量拉取结果不再被连带丢弃；`invalidateAllCache()` 递增**所有已知实例**代次而非 `clear()`（清空会让代次回到 0，在途任务反而被误判有效）。
- `refreshInstanceStats` / `refreshTrackerStats` 返回 `{ stats|trackers, failed }`，失败实例不再被静默 `filter` 掉。

### M6：会话刷新竞态
- qB：构造函数新增 `sessionVersion`（登录成功 +1）；`request()` 记录「发出请求时的代次」，仅当代次未变才清空 cookie 重登——迟到的 401 不会清掉期间刚登录的新会话；**403 单独处理**（权限 / IP 封禁 / CSRF，重登无效）。
- Transmission：新增 `sessionVersion` 与 `MAX_SESSION_RETRIES=2`；409 仅同代次才采纳服务端新 sid，其余复用当前会话；重试保留有限自纠（旧实现 `retry=false` 后再遇 409 直接失败）。超时重试仍只对幂等只读方法生效，签名由 `retry` 改为 `attempt / sessionAttempt` 两个计数。

### M7：失败不再被伪装成成功 / 全 0
- `getSummary` 新增 `partial` 与 `errors`；全部实例失败时**保留上一次成功的数据**，不再写入空数组让页面瞬间显示「0 个实例」。
- `navigation.service.js` 全失败时不执行 `statsCache.clear()`，导出 `getNavigationStatsMeta()`；controller `refresh-stats` 返回 `{ items, stats }`（前端 `getNavigation()` 契约不变）。
- 前端：`NavigationPage` 用 `loadError` 区分「加载失败」与「暂无数据」并按 `stats.allFailed / partial` 提示；`ClientToolbar` 按 `fetchTorrents` 的 `true / false / undefined` 决定提示；`instances.refreshInstancesStatus` 返回 `{ ok, ... }`，`ClientPanel` 不再无条件弹「状态已更新」。

### M8：URL 白名单、导入确认与路径编码
- `NavigationPage.handleCardClick` 经 `safeExternalUrl()`：`new URL()` + **仅 http/https** + 拒绝 userinfo，堵住 `javascript:` / `data:` / `file:` 开放跳转。
- `NavigationImportDialog` 加 **5MB 上限**（文件与粘贴文本都校验）、预览条目数、`ElMessageBox.confirm` 二次确认；用 `extractImportItems` 正确识别 `config/items/data/navigation` 包装对象。
- `NavigationFormDialog` 域名 / Trackers validator 改为 `new URL()` + 协议白名单（tracker 允许 `udp`，与后端一致）+ 控制字符校验，Trackers 表单项补 `prop` 让规则生效。
- `api/torrents.js` 全部路径段统一 `encodeURIComponent`（原仅分类 / 标签编码），`api/navigation.js` 的 id 同样编码。

### M9：密钥写入 fail-fast
- `utils/crypto.js`：写 `data/secret.key` 失败直接抛错并给出「修复 data/ 权限或设置 `APP_SECRET`」指引，不再用内存临时密钥加密新密码（否则重启后 `decrypt` / `loadInstances` 抛错、服务拒绝启动且凭据永久丢失）。
- 旧 `enc:` 格式字段数不正确时明确抛「历史凭据格式损坏」，不再静默把密文原文当明文密码返回。

### M10：注入防护与健壮性
- `utils/url-guard.js`：`validateTorrentLinks` 保持同步签名并加**字面量内网 IP** 检查与 `allowPrivate` 开关；新增 `validateTorrentLinksAsync`（接 `assertPublicTarget` 做 DNS 级校验）、`validateTrackerUrl`（http/https/udp 白名单 + CRLF / userinfo 防护）。
- `torrent.service.js`：`addTorrent` 走严格异步校验，由 `ALLOW_PRIVATE_OUTBOUND` 开关放宽（**默认严格**）；`replaceTrackers` 对 old/new tracker 都做 URL + 控制字符校验，非法参数在到达下载器前返回 400。
- `aggregate.service.js` `getCrossSeed` 搜索改 `String(seed.name || '')`，种子缺 `name` 不再抛 TypeError → 500。
- `QBittorrentClient.getSyncMainData` 加 `maxSyncQueueDepth = 8`：队列堆积时返回 `skipped: true`，rid 未推进故下次仍能取到同样增量，不丢数据。
- `frontend/src/api/http.js` 拦截器：按 401 / 403 / 400 业务错误 / 5xx / 超时 / 网络中断 / 取消请求分别提示；去重 key 由「消息文本」改为 `status:method:url`，避免不同接口互相吞提示；取消请求静默拒绝。

### 新增回归测试（后端 +18、前端 +10，共 28 项）
- 后端 `utils.test.js` +6：`mapWithConcurrencySettled` 明细、`mapWithConcurrency` 错误携带部分结果、旧 `enc:` 损坏抛错、字面量内网 IP / `allowPrivate`、异步严格校验、tracker URL 协议与 CRLF。
- 后端 `clients.test.js` +7：版本探测失败 → 拒绝写入 / 读路径降级 / 自愈后按 4.x 写入；`setTags` 差集与逗号拒绝；`replaceTrackers` 先加后删与失败步骤；迟到 401 不清新会话；403 不重登；增量队列上限；Transmission 批量写部分失败明细。
- 后端 `services.test.js` +5：per-instance 代次隔离（A 失效不丢弃 B 在途结果）、`getSummary` 的 `partial/errors`、辅种搜索缺 `name`、tracker 注入 / 内网链接 400、`navigationService` 全失败保留旧统计 + `allFailed`。
- 前端 `api-torrents.test.js` +1（特殊字符路径编码）、`navigation-export.test.js` +3（外链白名单、导入预览与 5MB、导航 id 编码）、**新增 `http-interceptor.test.js` +6**（成功解包、401/403、超时/网络中断、业务错误与 5xx、取消请求、结构化去重）。

### 验证结果
- 后端 **76/76**（原 58 + 18）、前端 **42/42**（原 32 + 10）、`npm run lint` **0 错误**。
- `vite build` 通过（1999 modules），确认改动的 5 个 `.vue` 模板语法与按需组件解析正常。
- 关键时序用例均由本地 mock 服务器实测：迟到 401 只登录 2 次、403 只登录 1 次、队列满时不下发请求且 rid 可恢复、全实例不可达时导航统计不清零。
- **行为变更提示**：`addTorrent` 的 http(s) 链接默认会做出站目标校验（拒绝解析到内网 / 保留地址）。纯内网部署若要添加内网种子链接，需设置 `ALLOW_PRIVATE_OUTBOUND=true`；magnet 链接不受影响。

### 本次改动文件（未提交 / 未推送）
- 后端源码：`clients/QBittorrentClient.js`、`clients/TransmissionClient.js`、`utils/concurrency.js`、`utils/crypto.js`、`utils/url-guard.js`、`services/aggregate.service.js`、`services/torrent.service.js`、`services/navigation.service.js`、`controllers/navigation.controller.js`
- 前端源码：`api/http.js`、`api/torrents.js`、`api/navigation.js`、`views/NavigationPage.vue`、`components/navigation/NavigationImportDialog.vue`、`components/navigation/NavigationFormDialog.vue`、`components/client/ClientToolbar.vue`、`components/client/ClientPanel.vue`、`stores/instances.js`、`utils/navigation-export.js`
- 测试：`backend/tests/utils.test.js`、`backend/tests/clients.test.js`、`backend/tests/services.test.js`、`frontend/tests/api-torrents.test.js`、`frontend/tests/navigation-export.test.js`、`frontend/tests/http-interceptor.test.js`（新增）
- 报告：`docs/CODE_REVIEW.md`

### 仍待处理 / 盲点
- **P3**：低风险与设计取舍（`downloadJson` 同步 `revokeObjectURL`、导出数组不过滤 `null`、移动 / 替换 Tracker 作用范围「全部种子」无二次确认、`setDefaultView` 后端失败未回滚、页面卸载后异步写回 store）。
- 未对真实 qBittorrent / Transmission 执行写验证（避免外部副作用）；M6 的并发时序结论来自本地 mock 复现。
- M9 的「写密钥文件失败」分支仅做代码审查确认，未单测模拟只读文件系统。
- 所有 `.vue` 组件仍无组件级测试；本次补的是纯函数与 http 拦截器，UI 行为依赖 `vite build` 编译验证。
- 含 P0 / P1 / `app.js` 缓存头修复 / `release-packages/` 在内的**全部改动仍未提交、未推送**。
