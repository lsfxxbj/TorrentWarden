# TorrentWarden

多下载客户端聚合管理与辅种（cross-seed）工具。把多个 qBittorrent / Transmission 实例集中到一个界面里查看、筛选和批量管理种子，并提供跨实例的辅种分析与站点导航。

## 功能

- **多实例聚合**：统一列出所有实例的种子，支持按状态、站点、目录、分类、标签筛选与排序
- **批量操作**：开始、暂停、删除（可选同时删除本地文件）、校验、重新汇报；跨实例时按实例分组下发
- **增量同步**：qBittorrent 基于 `sync/maindata` 的 `rid` 增量刷新，失败自动回退全量
- **辅种分析**：按 infohash 找出在多个实例同时做种的种子，支持搜索与详情查看
- **仪表盘**：上传/下载速度历史、实例状态、Tracker 分布统计
- **站点导航**：导航项管理、图标本地化、种子与站点的关联统计
- **细节管理**：分类 / 标签 / Tracker 管理、文件优先级、Peer 与 Tracker 详情

## 界面预览

> 截图中的种子名称、Hash 与本地路径已做脱敏处理；实例内网地址为真实环境地址。

### 首页

![首页](docs/screenshots/home.png)

### 客户端

![客户端：多实例种子列表与详情面板](docs/screenshots/client.png)

### 辅种

![辅种管理：跨实例种子分析](docs/screenshots/cross-seed.png)

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | Vue 3、Vite 5、Pinia、Element Plus、ECharts |
| 后端 | Node.js（ESM）、Express 4、axios、multer |
| 客户端适配 | qBittorrent WebUI API v2、Transmission RPC |

## 目录结构

```
backend/
  src/
    routes/ controllers/ services/   # 分层：路由 → 控制器 → 服务
    clients/                         # QBittorrentClient / TransmissionClient 适配器
    models/                          # 实例、导航项的本地 JSON 存储
    utils/                           # 配置、加解密、异步包装
  config/settings.json               # 缓存 TTL 等默认配置
  Dockerfile
frontend/
  src/
    api/                             # 统一封装的后端请求（仅此处引入 axios）
    stores/                          # Pinia 状态
    components/ views/ composables/ utils/
  vite.config.js
```

## 快速开始

### 环境要求

- Node.js 18+
- 已运行并开启 WebUI / RPC 的 qBittorrent 或 Transmission 实例

### 后端

```bash
cd backend
npm install
npm start          # http://localhost:3000
```

### 前端（开发模式）

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173，/api 与 /icons 已代理到 3000 端口
```

Vite 开发服务器已把 `/api` 与 `/icons` 代理到 `http://localhost:3000`，因此开发时前后端需同时启动。

### 生产模式

```bash
cd backend
npm run start:prod   # 先构建前端，再由 Express 提供静态文件
```

也可设置环境变量 `FRONTEND_DIST` 指向已有的前端构建目录。仓库提供 `backend/Dockerfile`，部署时请按实际环境挂载配置与数据目录。

## 配置

- 客户端实例在应用内通过「实例管理」添加，数据保存到 `backend/data/clients.json`，密码经 AES-256-CBC 加密后落盘。
- 加密主密钥来自环境变量 `APP_SECRET`；未设置时会在 `backend/config/secret.key` 自动生成。
- 缓存与刷新间隔等默认值见 `backend/config/settings.json`，也可在应用内「设置」中调整。
- 可选环境变量：`PORT`（默认 `3000`）、`ALLOWED_ORIGINS`（CORS 白名单，逗号分隔）、`FRONTEND_DIST`、`CONFIG_FILE`、`DATA_FILE`、`NAVIGATION_FILE`、`APP_SECRET`。

> **请勿把 `backend/config/secret.key`、`backend/data/clients.json`、`backend/data/navigation.json` 提交到版本库**；仓库已通过 `.gitignore` 排除它们。clone 后首次启动会自动生成密钥与空数据文件。

## 接口概览

所有接口挂载在 `/api` 下：

| 路径 | 用途 |
| --- | --- |
| `/api/instances` | 实例增删改查、连接测试、设为默认 |
| `/api/torrents` | 列表、增量同步、文件/Tracker/Peer 详情、批量操作、添加种子 |
| `/api/aggregate` | 汇总统计、辅种分析 |
| `/api/navigation` | 导航项与统计 |
| `/api/config` | 缓存配置读写 |

## 说明

本项目仍在开发中，接口与数据结构可能调整。部署到生产环境前，请自行评估网络暴露范围与访问认证等安全配置。
