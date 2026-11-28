# Node 运行时基线：两个构建阶段共用，避免版本漂移。
# Node 20 (Iron) 已于 2026-04-30 EOL，不再接收安全更新；改用仍在维护期的
# Node 22 LTS（安全更新至 2027-04-30），与本地开发/测试环境（22.22.2）一致，
# 并满足 unplugin-vue-components(>=20.19) 与 ESLint 10(^22.13) 的 engines 要求。
# 默认用滚动的 <major>-alpine 标签以自动接收 22.x 安全补丁；若需完全可复现，
# 通过 build-arg 固定到具体 patch（见 docker-compose.yml 的 NODE_IMAGE）。
ARG NODE_IMAGE=node:22-alpine

# 第一阶段：构建前端
FROM ${NODE_IMAGE} AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 第二阶段：运行后端
FROM ${NODE_IMAGE}
WORKDIR /app

# 复制后端依赖
COPY backend/package*.json ./
RUN npm ci --omit=dev

# 复制后端源代码
COPY backend/src ./src

# 复制前端构建产物到 /app/public
COPY --from=frontend-build /app/frontend/dist ./public

# 设置前端静态文件目录环境变量
ENV FRONTEND_DIST=/app/public

# 创建数据目录和配置目录，并以非 root 用户运行
RUN mkdir -p /app/data /app/config && chown -R node:node /app
USER node

EXPOSE 3000
CMD ["node", "src/index.js"]
