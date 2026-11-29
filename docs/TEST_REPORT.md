# TorrentWarden 测试与实例适配报告

日期：2026-11-30  
范围：后端服务层与客户端适配器、前端 API 与 store、真实 qBittorrent / Transmission 实例的功能验证。

## 1. 结论摘要

| 项目 | 结果 |
| --- | --- |
| 后端单元测试 | **37 / 37 通过** |
| 前端单元测试 | **22 / 22 通过** |
| 代码检查 | `npm run lint` 0 错误、0 警告 |
| 依赖安全 | `npm audit` 0 漏洞 |
| 真实实例 | 10 个全部连通（qB 5 个、Transmission 5 个） |
| 下载验证 | 9 个测试种子全部下载到 100% |
| 兼容性修复 | 7 项 qB 5.x 问题 + 1 项Transmission 代理问题，已提交 |

后端整体覆盖率 **78.55% 行 / 78.65% 分支 / 87.38% 函数**；前端整体覆盖率 **73.19% 行 / 57.43% 分支 / 70% 函数**。

## 2. 测试体系与运行方式

| 层 | 框架 | 测试文件 | 用例数 | 命令 |
| --- | --- | --- | --- | --- |
| 后端客户端适配 | Node `node:test` + mock HTTP 服务 | `backend/tests/clients.test.js` | 18 | `npm test --prefix backend` |
| 后端实例管理 | Node `node:test` + 临时数据文件 | `backend/tests/instance.test.js` | 5 | 同上 |
| 后端服务层 | Node `node:test` + 双 mock 实例 + 失败/禁用实例 | `backend/tests/services.test.js` | 9 | 同上 |
| 后端工具函数 | Node `node:test` | `backend/tests/utils.test.js` | 5 | 同上 |
| 前端 API | Vitest 5.1.2 + mock axios | `frontend/tests/api-torrents.test.js` | 5 | `npm test --prefix frontend` |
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
| tr-9097 | Transmission 4.1.2 | 正常 | 无任务 | 列表/统计接口验证通过 |
| tr-9098 | Transmission 4.1.0 | 正常 | 无任务 | 同上 |
| tr-9099 | Transmission 4.0.5 | 正常 | 无任务 | 同上 |

### 5.2 能力适配矩阵

| 能力 | qB 4.x | qB 5.x | Transmission | 验证方式 |
| --- | --- | --- | --- | --- |
| 登录 / 会话 | 兼容（mock 验证，无真实 4.x 实例） | 支持（204 + SID） | 支持（session-id 握手） | 真实实例 + mock 测试 |
| 种子列表 / 详情 / Peer | 支持 | 支持 | 支持 | 真实实例 |
| 增量同步 `rid` | 支持 | 支持 | recently-active（实现，未做真实断言） | mock 测试 + qB 真实调用 |
| 添加种子并下载 | 支持 | 支持 | 支持 | 9 个种子全部 100% |
| 批量动作（启停/删除/校验/重汇报） | 支持 | 支持 | 适配器已实现 | qB 真实实例 |
| 文件优先级 | 旧映射 0/1/2/6 | 新映射 0/1/6/7/-1 | 不适用 | 双版本 mock + qB 真实回读 |
| 标签 / 限速 | 旧参数名 | 已改为 `hashes` + `limit` | 标签已实现 | qB 真实实例 + mock |
| Tracker 替换 | 已适配 | 参数改为 `hash` | 适配器已实现 | qB 真实实例 + mock |
| 分类改名 | 原生端点 | 组合 create/set/remove 实现 | 不适用 | qB 5.x 真实实例 |
| 暂停状态识别 | `pausedUP/DL` | `stoppedUP/DL` | 状态枚举映射 | qB 5.1 真实实例 |
| 辅种聚合 | 支持 | 支持 | 支持 | 9 个种子、同 hash 跨 7 实例分组 |
| HTTP 代理环境 | 正常 | 正常 | 需 `proxy: false` | 真实环境修复 |

## 6. 已修复的兼容性问题

1. 标签接口参数 `hash` → `hashes`（qB 5.x）。
2. 限速接口参数 `hash`/`dlLimit`/`upLimit` → `hashes`/`limit`。
3. Tracker 增删参数 `hashes` → `hash`。
4. 移除的 `renameCategory` 端点改为组合调用并保留分类选项。
5. 文件优先级按 4.x / 5.x 版本分别映射，修复无效值 2 与默认档位误显示。
6. 新增 `stoppedUP` / `stoppedDL` 状态识别。
7. 用户输入校验错误统一返回 400（原为 500）。
8. Transmission RPC 禁用系统代理，避免被重定向到 WebUI 页面。

## 7. 已知限制

- `TransmissionClient.js` 行覆盖率 39.10%：真实实例的只读路径已验证，但写操作尚缺自动化用例。
- 前端 `.vue` 组件与 `useAsyncLoad` 尚未纳入测试。
- 辅种接口为 stale-while-revalidate：TTL 过期后首次调用可能返回旧数据，刷新后才是最新的；前端已有二次刷新场景覆盖。
- 测试期间生成的 9 个种子仍保留在真实实例中（64KB / 128KB，均为本地生成的无版权内容），可按需清理。
- 早期用于验证的 1KB 旧种子文件 fixture 本身不合法，qB 正确拒绝了添加，属于预期行为。

## 8. 相关提交

| 提交 | 内容 |
| --- | --- |
| `8c80b27` | 7 项 qB 5.x API 兼容修复 + Transmission 代理修复 + 回归测试 |
| `9cf0da4` | qB 客户端与实例管理回归测试 |
| `0631aa0` | torrent 与 aggregate 服务层回归测试 |
| `63a3f81` | 前端 torrent 与 aggregate 单元测试 |
