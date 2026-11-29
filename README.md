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
| 前端 | Vue 3、Vite 6、Pinia、Element Plus、ECharts |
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
  config/settings.json               # 缓存 TTL 等默认配置（入库）
  config/navigation.json             # 导航项（入库，请按需修改其中的站点信息）
  data/                              # 运行时数据：实例凭据、加密主密钥与图标缓存（整个目录不入库）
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

- Node.js 20.19+（开发、前端构建与 lint；`unplugin-vue-components` 与 ESLint 10 的下限要求）。仅运行后端服务时 Node.js 18+ 即可。
- Docker 镜像默认基于 Node 22 LTS（`node:22-alpine`，维护至 2027-04-30）；Node 20 已于 2026-04-30 EOL，不再使用。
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

### 代码检查与测试

项目根目录是统一的 lint 入口（ESLint 10 flat config），同时覆盖后端与前端：

```bash
cd <项目根目录>
npm install            # 安装工作区 lint 依赖
npm run lint           # 检查 backend/src、backend/tests、frontend/src 与 vite.config.js

cd backend
npm test               # 后端 node:test 单元测试，零外部依赖

cd frontend
npm test               # 前端 Vitest 单元测试（api / store 层）
```

根目录 `npm test` 会依次执行后端与前端测试，`npm run test:coverage` 会分别用 Node 内置覆盖率与 Vitest v8 输出覆盖率（产物写入 `frontend/coverage/`，已 gitignore）。在 `backend/` 或 `frontend/` 目录内执行 `npm run lint` 也会转发到根目录的同一套配置。

### 前端按需引入约定

Element Plus 组件、`v-loading` 指令与 `@element-plus/icons-vue` 图标由 `unplugin-vue-components` 在构建期自动按需引入，`main.js` 不再全量注册：

- 模板里直接写 `<el-button>` / `<Refresh />` 即可，新增组件或图标无需手动 import。
- 命令式 API（`ElMessage` / `ElMessageBox`）走 `frontend/src/utils/element-plus.js`；业务代码里写的 `from 'element-plus'` 会被 Vite 精确 alias 重定向到该出口，避免命中整包入口导致产物膨胀。
- 中文 locale 由 `App.vue` 的 `<el-config-provider>` 提供。

### 依赖安全与版本约定

`npm audit` 需在 `backend/` 与 `frontend/` 分别执行（根目录只扫描 lint 工具链）。前端固定在 Vite 6.4.6：npm 会建议 `vite@8.4.0`（跨 3 个 major），但 6.4.6 已带 `esbuild ^0.25.0`、且版本高于受影响的 `<=6.4.3`，足以覆盖全部已知 vite / esbuild 公告，同时 `@vitejs/plugin-vue@5.2.4` 的 peer 明确支持 `^6.0.0`。**不要**在未重新验证按需引入 resolver 的情况下运行 `npm audit fix --force`。

### 生产模式

```bash
cd backend
npm run start:prod   # 先构建前端，再由 Express 提供静态文件
```

也可设置环境变量 `FRONTEND_DIST` 指向已有的前端构建目录。使用容器部署请参见 [Docker 部署](#docker-部署)。

## Docker 部署

`backend/Dockerfile` 采用两阶段构建：第一阶段构建前端，第二阶段只安装后端运行依赖，并把前端产物放到 `/app/public`，由 Express 同时托管页面与 `/api`。仓库另附 `docker-compose.yml` 与 `.dockerignore`。

### 构建镜像

> 构建上下文必须是**项目根目录**：Dockerfile 内同时引用了 `frontend/` 与 `backend/`，需显式指定 `-f`。

```bash
docker build -f backend/Dockerfile -t torrentwarden:latest .
```

### 运行（docker run）

```bash
# 生成主密钥并妥善保存；丢失后已加密的实例密码将无法解密
openssl rand -hex 32

docker run -d \
  --name torrentwarden \
  -p 127.0.0.1:3000:3000 \
  -e APP_SECRET=<上一步生成的 64 位十六进制字符串> \
  -e AUTH_USER=<自定义用户名> \
  -e AUTH_PASS=<自定义强密码> \
  -v "$PWD/docker-data/config:/app/config" \
  -v "$PWD/docker-data/data:/app/data" \
  --restart unless-stopped \
  torrentwarden:latest
```

默认只绑定 `127.0.0.1:3000`，访问 `http://localhost:3000`。若需要局域网 / 公网访问，请把端口映射改为 `-p 3000:3000`，并**同时设置 `AUTH_USER` 与 `AUTH_PASS`**（或在反向代理层做认证 + HTTPS）——未设置凭据时 API 不做鉴权。浏览器会弹出 Basic 认证框，后续同源请求自动携带凭据，前端无需改动。

### 运行（Compose，推荐）

```bash
# 在项目根目录创建 .env（.env 已被 .gitignore 排除）
printf 'APP_SECRET=%s\n' "$(openssl rand -hex 32)" > .env

docker compose up -d --build
docker compose logs -f
```

`docker-compose.yml` 已配置端口映射（默认仅绑定 `127.0.0.1`）、两个持久化卷、健康检查（打 `/api/health`，不触碰下载器）与重启策略；未设置 `APP_SECRET` 时 Compose 会直接报错，避免生成一次性密钥。在 `.env` 中追加 `AUTH_USER` / `AUTH_PASS` 即可启用访问认证。

### 持久化路径

| 容器路径 | 内容 | 说明 |
| --- | --- | --- |
| `/app/public` | 前端构建产物 | 镜像内置（`FRONTEND_DIST=/app/public`），无需挂载 |
| `/app/config` | `settings.json`、`navigation.json` | **必须持久化**：导航项配置 |
| `/app/data` | `clients.json`、`secret.key`、`icons/` | **必须持久化**：实例凭据、加密主密钥与图标缓存；密钥变化会导致已保存的实例密码解密失败、启动报错 |

仓库已提供 `backend/config/settings.json` 与 `backend/config/navigation.json`；镜像不会内置这两份配置（见 `.dockerignore`），容器内由持久化卷提供，文件不存在时程序会自动创建默认配置、空列表与随机密钥。若设置了 `APP_SECRET`，密钥不再落盘，此时 `/app/config` 保存 `settings.json` 与 `navigation.json`。

### 环境变量

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `APP_SECRET` | 无 | 加密主密钥，强烈建议显式设置 |
| `AUTH_USER` / `AUTH_PASS` | 空 | 同时设置后启用 Basic 认证，保护所有 `/api` 请求（`/api/health` 豁免）；未设置时请在反向代理层做认证 |
| `ALLOW_PRIVATE_ICON_HOSTS` | `false` | 是否允许图标下载访问内网 / 保留地址。默认拒绝，防止 SSRF |
| `ALLOWED_SAVE_ROOTS` | 空 | 下载器保存路径白名单（逗号分隔）；设置后 `addTorrent` / `moveTorrents` 只能写入这些根目录 |
| `ICON_DIR` | `backend/data/icons` | 运行时图标目录，写入方与 `/icons` 静态服务共用同一个值 |
| `PORT` | `3000` | 监听端口；修改时需同步调整端口映射 |
| `ALLOWED_ORIGINS` | `http://localhost:5173` | CORS 白名单（逗号分隔）。容器内前后端同源，一般无需修改 |
| `FRONTEND_DIST` | `/app/public`（镜像内已设） | 前端静态目录 |
| `CONFIG_FILE` | `/app/config/settings.json` | 应用默认配置文件路径 |
| `DATA_FILE` | `/app/data/clients.json` | 实例凭据文件路径 |
| `NAVIGATION_FILE` | `/app/config/navigation.json` | 导航项文件路径 |

### 连接下载器

- 下载器在局域网（例如 `192.168.1.9`）：默认 bridge 网络可直接访问，在「实例管理」中照常填写地址。
- 下载器在宿主机且只监听 `127.0.0.1`：Linux 可用 `network_mode: host`，或添加 `--add-host=host.docker.internal:host-gateway` 并把主机填为 `host.docker.internal`；Docker Desktop 可直接使用 `host.docker.internal`。
- IPv6 地址可直接填写（如 `::1`）或写成 `[::1]`，保存时会自动规范化为带方括号的形式；暂不支持带 zone 后缀（如 `fe80::1%eth0`）的地址。

### 注意

- 镜像默认基于 Node 22 LTS（`node:22-alpine`），两个构建阶段共用同一基线，并以非 root 用户 `node` 运行；Node 20 已于 2026-04-30 EOL。对外暴露前仍建议配置反向代理与 HTTPS。
- 导航图标统一存放在 `backend/data/icons`（容器内为 `/app/data/icons`，已随持久化卷保留），由后端 `/icons` 静态目录对外提供；前端不再内置图标，新增图标只需落盘到该目录即生效，无需重新构建前端。
- **从旧版本升级**：导航数据已由 `data/` 迁到 `config/`。若 `docker-data/data/navigation.json` 仍存在，请先把它移动到 `docker-data/config/navigation.json`，否则升级后导航项会显示为空（本地运行同理，移动 `backend/data/navigation.json` → `backend/config/navigation.json`）。
- 升级时保留 `docker-data/` 与 `.env`，重新 `docker compose up -d --build` 即可；**不要删除 `/app/data/secret.key` 或更换 `APP_SECRET`**。
- **从旧版本升级（密钥路径）**：加密主密钥已由 `config/secret.key` 迁到 `data/secret.key`。若 `docker-data/config/secret.key` 仍存在，请先把它移动到 `docker-data/data/secret.key`（本地运行同理，移动 `backend/config/secret.key` → `backend/data/secret.key`），否则升级后会生成新密钥，导致已保存的实例密码无法解密。

### Node 基线升级

`backend/Dockerfile` 顶部用 `ARG NODE_IMAGE` 统一两个构建阶段的 Node 镜像，`docker-compose.yml` 将其映射为构建参数 `NODE_IMAGE`（默认 `node:22-alpine`）：

- Node 20 已于 2026-04-30 EOL；Node 22 处于维护 LTS，安全更新至 **2027-04-30**，之后应迁移到 Node 24 LTS（至 2028-04-30）或当时的 Active LTS。
- 默认使用滚动标签以自动接收 22.x 补丁；如需完全可复现，在项目根目录 `.env` 中设置 `NODE_IMAGE=node:22.23.4-alpine`（具体 patch 请按 Docker Hub 实际标签填写）后重新构建。
- 升级基线只需改这一处，然后执行 `docker compose up -d --build`，并至少验证 `npm ci`、`npm run build` 与 `/api/health`。
- 本机没有 Docker 时，可在临时目录复刻构建阶段：复制 `frontend/package.json` 与 `frontend/package-lock.json` 后执行 `npm ci && npm run build`；后端用 `npm ci --omit=dev`。

## 配置

- 客户端实例在应用内通过「实例管理」添加，数据保存到 `backend/data/clients.json`，密码经 AES-256-GCM 加密后落盘（带认证标签，可检测密文篡改；历史 CBC 密文仍可读取，下次保存时自动升级为新格式）。
- 导航项在应用内通过「导航」页面维护，数据保存到 `backend/config/navigation.json`；仓库附带的这份含真实站点配置，请按需修改。
- 加密主密钥来自环境变量 `APP_SECRET`；未设置时会在 `backend/data/secret.key` 自动生成。
- 缓存与刷新间隔等默认值见 `backend/config/settings.json`，也可在应用内「设置」中调整。
- 可选环境变量：`PORT`、`ALLOWED_ORIGINS`、`FRONTEND_DIST`、`CONFIG_FILE`、`DATA_FILE`、`NAVIGATION_FILE`、`ICON_DIR`、`APP_SECRET`、`AUTH_USER`、`AUTH_PASS`、`ALLOW_PRIVATE_ICON_HOSTS`、`ALLOWED_SAVE_ROOTS`（详见「环境变量」表）。

> `backend/data/` 整个目录（含加密主密钥）不入库。`backend/config/navigation.json` 随仓库提供，含真实站点域名与 tracker 地址；该文件已被 git 追踪，在应用内改动后会出现在 `git status` 中，提交前请核对内容。clone 后首次启动会自动生成密钥与空实例列表。

## 接口概览

所有接口挂载在 `/api` 下：

| 路径 | 用途 |
| --- | --- |
| `/api/instances` | 实例增删改查、连接测试、设为默认 |
| `/api/torrents` | 列表、增量同步、文件/Tracker/Peer 详情、批量操作、添加种子 |
| `/api/aggregate` | 汇总统计、辅种分析 |
| `/api/navigation` | 导航项与统计 |
| `/api/config` | 缓存配置读写 |
| `/api/health` | 轻量健康检查（不访问下载器，认证豁免） |

## 说明

本项目仍在开发中，接口与数据结构可能调整。部署到生产环境前请确认：

- 服务是否仍只绑定 `127.0.0.1`；若需要远程访问，务必设置 `AUTH_USER` / `AUTH_PASS` 或在反向代理层做认证。
- Basic 认证凭据以 base64 明文传输，公网访问必须配合 HTTPS。
- CORS 白名单只约束浏览器，不是访问控制；不要用 `ALLOWED_ORIGINS` 代替鉴权。
- 图标下载默认拒绝内网 / 保留地址（含云元数据），只有确实需要访问内网图床时才设置 `ALLOW_PRIVATE_ICON_HOSTS=true`。
