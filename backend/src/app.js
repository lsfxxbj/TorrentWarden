import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import routes from './routes/index.js';
import errorHandler from './middlewares/error.handler.js';
import authMiddleware from './middlewares/auth.js';
import { ICON_DIR } from './utils/paths.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// 中间件
const allowedOrigins = (process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:5173'])
  .map(origin => origin.trim())
  .filter(Boolean);
app.use(cors({ origin: allowedOrigins }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 轻量健康检查：不触碰任何下载器，供容器 healthcheck 使用
app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: Math.floor(process.uptime()) });
});

// 静态文件：导航图标（与 navigation.model.js 共用同一个 ICON_DIR）
app.use('/icons', express.static(ICON_DIR));

// 可选认证：设置 AUTH_USER + AUTH_PASS 后所有 /api 请求都需要 Basic 凭据
app.use('/api', authMiddleware);

// API 路由
app.use('/api', routes);

// 前端静态文件目录：优先使用环境变量，否则默认为 backend/frontend/dist
const frontendDist = process.env.FRONTEND_DIST || path.resolve(__dirname, '../../frontend/dist');
app.use(express.static(frontendDist, {
  // 入口 HTML 必须禁止缓存，避免发版后浏览器继续引用旧版本的静态资源
  setHeaders(res, filePath) {
    if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
  },
}));

// SPA 回退：所有非 /api 和非 /icons 的 GET 请求返回 index.html
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/icons')) {
    return next();
  }
  const indexPath = path.join(frontendDist, 'index.html');
  fs.access(indexPath, fs.constants.F_OK, (err) => {
    if (err) {
      // 前端构建文件不存在，返回友好提示
      res.status(404).json({
        error: '前端未构建或静态目录配置错误',
        hint: '开发模式请访问 http://localhost:5173；生产模式请设置环境变量 FRONTEND_DIST 指向前端构建目录',
      });
    } else {
      res.sendFile(indexPath, { headers: { 'Cache-Control': 'no-store' } });
    }
  });
});

// 统一错误处理
app.use(errorHandler);

export default app;