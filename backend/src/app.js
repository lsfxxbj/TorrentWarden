import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import routes from './routes/index.js';
import errorHandler from './middlewares/error.handler.js';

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

// 静态文件：导航图标
app.use('/icons', express.static(path.join(__dirname, '..', 'data', 'icons')));

// API 路由
app.use('/api', routes);

// 前端静态文件目录：优先使用环境变量，否则默认为 backend/frontend/dist
const frontendDist = process.env.FRONTEND_DIST || path.resolve(__dirname, '../../frontend/dist');
app.use(express.static(frontendDist));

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
      res.sendFile(indexPath);
    }
  });
});

// 统一错误处理
app.use(errorHandler);

export default app;