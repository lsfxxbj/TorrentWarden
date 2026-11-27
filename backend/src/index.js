import app from './app.js';
import { getConfig } from './utils/config.js';

const PORT = process.env.PORT || 3000;

// 启动时预加载配置：配置文件损坏时立即失败，避免服务带着默认配置运行并覆盖用户配置
getConfig();

app.listen(PORT, () => {
  console.log(`后端服务已启动：http://localhost:${PORT}`);
});