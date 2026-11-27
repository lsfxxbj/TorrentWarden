# 第一阶段：构建前端
FROM node:18-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 第二阶段：运行后端
FROM node:18-alpine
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

# 创建数据目录和配置目录
RUN mkdir -p /app/data /app/config

EXPOSE 3000
CMD ["node", "src/index.js"]