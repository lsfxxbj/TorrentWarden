# TorrentWarden 测试与实例适配报告

日期：2026-11-30  
范围：后端服务层与客户端适配器、前端 API 与 store、真实 qBittorrent / Transmission 实例的功能验证。

## 1. 结论摘要

| 项目 | 结果 |
| --- | --- |
| 后端单元测试 | **41 / 41 通过** |
| 前端单元测试 | **24 / 24 通过** |
| 代码检查 | `npm run lint` 0 错误、0 警告 |
| 依赖安全 | `npm audit` 0 漏洞 |
| 真实实例 | 10 个全部连通（qB 5 个、Transmission 5 个，覆盖 4.0.5–4.1.4） |
| 下载验证 | 12 个测试种子全部下载到 100% |
| 兼容性修复 | 7 项 qB 5.x + 1 项 Transmission 代理 + 3 项 Transmission（分类/限速/Tracker），已提交 |

后端整体覆盖率 **78.55% 行 / 78.65% 分支 / 87.38% 函数**；前端整体覆盖率 **73.19% 行 / 57.43% 分支 / 70% 函数**。

## 2. 测试体系与运行方式

| 层 | 框架 | 测试文件 | 用例数 | 命令 |
| --- | --- | --- | --- | --- |
| 后端客户端适配 | Node `node:test` + mock HTTP 服务 | `backend/tests/clients.test.js` | 21 | `npm test --prefix backend` |
| 后端实例管理 | Node `node:test` + 临时数据文件 | `backend/tests/instance.test.js` | 5 | 同上 |
| 后端服务层 | Node `node:test` + 双 mock 实例 + 失败/禁用实例 | `backend/tests/services.test.js` | 10 | 同上 |
| 后端工具函数 | Node `node:test` | `backend/tests/utils.test.js` | 5 | 同上 |
| 前端 API | Vitest 5.1.2 + mock axios | `frontend/tests/api-torrents.test.js` | 5 | `npm test --prefix frontend` |
| 前端能力矩阵 | Vitest 5.1.2 | `frontend/tests/client-capabilities.test.js` | 2 | 同上 |
| 前端 store | Vitest 5.1.2 + Pinia + element-plus stub | `frontend/tests/torrents-store.test.js` | 17 | 同上 |

根目录 `npm test` 一次执行全部测试；`npm run test:coverage` 分别输出后端 Node 内置覆盖率与前端 Vitest v8 覆盖率。

## 3. 后端测试结果与覆盖率

| 模块 | 行 | 分支 | 函数 | 关键覆盖内容 |
| --- | --- | --- | --- | --- |
| `QBittorrentClient.js` | 99.62% | 87.43% | 98.21% | 登录兼容、401 重试、增量同步 rid/removed/失败恢复、详情映射、状态/错误码、5 类动作、统计、写操作、标签/分类 CRUD |
| `instance.service.js` | 94.33% | 70.11% | 100% | 实例 CRUD、密码保留、缓存失效、默认实例回退、版本探测失败 TTL、禁用实例跳过 |
| `torrent.service.js` | 90.44% | 73.83% | 97.10% | 种子映射、原生统计、增量、单实例失败聚合、详情校验、动作/添加/文件/标签/限速/移动/Tracker、分类标签 CRUD、400 校验 |
| `aggregate.service.js` | 94.33% | 76.27% | 94.23% | 增量聚合、按哈希查询、汇总与 Tracker 统计、辅种分组/二次归并、搜索分页、缓存失效、全失败错误 |
| 全项目 | 78.55% | 78.65% | 87.38% | — |

测试输出中 `qb-bad` 的 500 堆栈是刻意构造的失败实例，用于验证错误聚合与退避，不影响结果。

## 4. 前端测试结果与覆盖率

| 模块 | 语句 | 分支 | 函数 | 行 |
| --- | --- | --- | --- | --- |
| `src/api/torrents.js` | 100% | 100% | 100% | 100% |
| `src/stores/torrents.js` | 77.22% | 65.78% | 73.56% | 79.58% |
| 前端整体 | 71.37% | 57.43% | 70% | 73.19% |

已覆盖：单实例与聚合接口的 URL/参数、分类标签名编码；store 的筛选/排序/分页/选中、全量与增量拉取、并发去重、批量动作按实例分组、summary 与 cross-seed 的缓存和并发去重。未覆盖：`.vue` 组件、`composables/useAsyncLoad.js`、导航/实例视图。

## 5. 实例与能力适配情况

### 5.1 真实实例清单

| 实例 | 版本 | 连接 | 种子状态 | 备注 |
| --- | --- | --- | --- | --- |
| qb-8081 | qBittorrent v5.3.0 | 正常 | 64KB 100%、128KB 多文件 100% | 默认实例；标签、限速、分类改名、优先级、停启实测 |
| qb-8082 | qBittorrent v5.3.0 | 正常 | 64KB 100% | Tracker 替换、移动保存位置实测 |
| qb-8083 | qBittorrent v5.2.3 | 正常 | 64KB 100%、128KB 100% | 跨版本兼容性验证 |
| qb-8084 | qBittorrent v5.1.0 | 正常 | 64KB 100% | `stoppedUP` 状态映射实测 |
| qb-8085 | qBittorrent v5.3.1 | 正常 | 64KB 100% | 跨版本兼容性验证 |
| tr-9095 | Transmission 4.1.4 | 正常 | 64KB 100% | 代理问题修复后完成下载 |
| tr-9096 | Transmission 4.1.3 | 正常 | 64KB 100% | 同上 |
| tr-9097 | Transmission 4.1.2 | 正常 | 64KB 100% | 跨版本写操作验证 |
| tr-9098 | Transmission 4.1.0 | 正常 | 64KB 100% | 跨版本写操作验证 |
| tr-9099 | Transmission 4.0.5 | 正常 | 64KB 100% | 最老版本兼容性验证（下载握手较慢，最终完成） |

### 5.2 能力适配矩阵

| 能力 | qB 4.x | qB 5.x | Transmission | 验证方式 |
| --- | --- | --- | --- | --- |
| 登录 / 会话 | 兼容（mock 验证，无真实 4.x 实例） | 支持（204 + SID） | 支持（session-id 握手） | 真实实例 + mock 测试 |
| 种子列表 / 详情 / Peer | 支持 | 支持 | 支持 | 真实实例 |
| 增量同步 `rid` | 支持 | 支持 | recently-active（实现，未做真实断言） | mock 测试 + qB 真实调用 |
| 添加种子并下载 | 支持 | 支持 | 支持 | 9 个种子全部 100% |
| 批量动作（启停/继续/校验/重汇报） | 支持 | 支持 | 5 个版本全部实测通过 | qB 真实实例 + Transmission 5 版本 |
| 文件优先级 | 旧映射 0/1/2/6 | 新映射 0/1/6/7/-1 | 5 个版本全部实测通过 | 双版本 mock + qB 真实回读 + Transmission 5 版本 |
| 标签 / 限速 | 旧参数名 | 已改为 `hashes` + `limit` | 5 个版本全部实测；限速需设 `downloadLimited` 开关 + kB/s(1000) | qB 真实实例 + Transmission 5 版本 |
| Tracker 替换 | 已适配 | 参数改为 `hash` | 5 个版本全部实测；用官方 `tracker_list`（旧的 `trackerReplace` 已失效） | qB 真实实例 + Transmission 5 版本 |
| 分类改名 | 原生端点 | 组合 create/set/remove 实现 | 不支持，返回 400「Transmission 不支持分类」，前端已隐藏入口 | qB 5.x 真实实例 + Transmission 5 版本 |
| 暂停状态识别 | `pausedUP/DL` | `stoppedUP/DL` | 状态枚举映射 | qB 5.1 真实实例 |
| 辅种聚合 | 支持 | 支持 | 支持 | 9 个种子、同 hash 跨 7 实例分组 |
| HTTP 代理环境 | 正常 | 正常 | 需 `proxy: false` | 真实环境修复 |

### 5.3 Transmission 跨版本实测（4.0.5 / 4.1.0 / 4.1.2 / 4.1.3 / 4.1.4）

在 5 个真实 Transmission 实例上逐版本执行同一组用例，共 **89/90** 项通过（唯一未通过项是 9099 首次检查时下载握手未完成，reannounce 并等待后达到 100%）。

| 用例 | 结果 |
| --- | --- |
| 限速 1500 B/s 写入并回读 2000 B/s | 5/5 通过 |
| 小限速 512 B/s 回读 1000 B/s（不再归零为不限速） | 5/5 通过 |
| 限速 0 取消并回读 0 | 5/5 通过 |
| 分类创建/改名/删除返回 400「Transmission 不支持分类」 | 5/5 通过 |
| 加标签、读文件详情、设文件优先级 | 5/5 通过 |
| 暂停 / 继续 / 重汇报 / 校验 | 5/5 通过 |
| 替换 Tracker（官方 `tracker_list`） | 5/5 通过 |
| 移动保存目录 | 5/5 通过 |
| 64KB 小种子下载到 100% | 5/5 通过（9099 延迟完成） |

此轮测试发现并修复了 3 个此前只在 qB 上验证、Transmission 未断言的问题：分类操作返回 500、限速从未生效（缺 `downloadLimited` 开关且单位用 1024）、替换 Tracker 使用已失效的 `trackerReplace`。

## 6. 已修复的兼容性问题

1. 标签接口参数 `hash` → `hashes`（qB 5.x）。
2. 限速接口参数 `hash`/`dlLimit`/`upLimit` → `hashes`/`limit`。
3. Tracker 增删参数 `hashes` → `hash`。
4. 移除的 `renameCategory` 端点改为组合调用并保留分类选项。
5. 文件优先级按 4.x / 5.x 版本分别映射，修复无效值 2 与默认档位误显示。
6. 新增 `stoppedUP` / `stoppedDL` 状态识别。
7. 用户输入校验错误统一返回 400（原为 500）。
8. Transmission RPC 禁用系统代理，避免被重定向到 WebUI 页面。
9. Transmission 分类操作抛无 status 的 Error 导致 500，改为 400 明确提示；前端按 `instance.type` 隐藏分类入口并加对话框防御。服务层其它"不支持/校验失败"错误也统一为 400。
10. Transmission 限速缺少 `downloadLimited` / `uploadLimited` 开关导致限速从未生效，且单位误用 1024；改为 kB/s(1000) + 开关，并保证小限速至少 1 kB/s 不会归零。回读同步按开关判断并换算单位。
11. Transmission 替换 Tracker 使用已移除的 `trackerReplace`，改为官方推荐的 `torrent-set` `tracker_list`（按 tier 分行），并移除被清空的空 tier。

## 7. 已知限制

- `TransmissionClient.js`：限速、分类、Tracker 替换等本轮修复的写操作已补 mock 自动化用例，并在 5 个真实版本上验证；其余写操作（标签分组、移动目录等）仍主要靠真实实例验证。
- 前端 `.vue` 组件与 `useAsyncLoad` 尚未纳入测试。
- 辅种接口为 stale-while-revalidate：TTL 过期后首次调用可能返回旧数据，刷新后才是最新的；前端已有二次刷新场景覆盖。
- 测试期间生成的 12 个种子仍保留在真实实例中（64KB / 128KB，均为本地生成的无版权内容），可按需清理。
- 早期用于验证的 1KB 旧种子文件 fixture 本身不合法，qB 正确拒绝了添加，属于预期行为。

## 8. 相关提交

| 提交 | 内容 |
| --- | --- |
| `8c80b27` | 7 项 qB 5.x API 兼容修复 + Transmission 代理修复 + 回归测试 |
| `9cf0da4` | qB 客户端与实例管理回归测试 |
| `0631aa0` | torrent 与 aggregate 服务层回归测试 |
| `63a3f81` | 前端 torrent 与 aggregate 单元测试 |
| `b2cd590` | 测试与实例适配报告 |
| `b34c2c1` | Transmission 分类操作改为 400，前端隐藏不支持入口 |
| `87aa59e` | 修正 Transmission 限速单位与开关 |
| `d3153fd` | Transmission 替换 Tracker 改用官方 `tracker_list` |
