import app from './app.js';
import { getConfig } from './utils/config.js';

const PORT = process.env.PORT || 3000;

// 启动时预加载配置：配置文件损坏时立即失败，避免服务带着默认配置运行并覆盖用户配置
getConfig();

if (!process.env.AUTH_USER || !process.env.AUTH_PASS) {
  console.warn('[安全提示] 未启用访问认证：请确保服务仅监听 127.0.0.1 或置于已认证的反向代理之后；'
    + '设置 AUTH_USER 与 AUTH_PASS 可启用 Basic 认证。');
}

app.listen(PORT, () => {
  console.log(`后端服务已启动：http://localhost:${PORT}`);
});