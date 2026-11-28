import axios from 'axios';
import { ElMessage } from 'element-plus';

const http = axios.create({
  baseURL: '/api',
  timeout: 15000,
});

// 同一错误在窗口期内只提示一次：定时轮询、并发请求、批量操作都会反复产生相同错误
const DEDUP_WINDOW_MS = 3000;
const MAX_TRACKED_MESSAGES = 200;
const recentErrors = new Map();

function showErrorOnce(message) {
  const now = Date.now();
  // 先淘汰过期项；消息文本各异时限制表大小，避免长期驻留内存中
  if (recentErrors.size > MAX_TRACKED_MESSAGES) recentErrors.clear();
  for (const [key, ts] of recentErrors) {
    if (now - ts >= DEDUP_WINDOW_MS) recentErrors.delete(key);
  }
  if (recentErrors.has(message)) return;
  recentErrors.set(message, now);
  ElMessage.error(message);
}

http.interceptors.response.use(
  (res) => res.data,
  (err) => {
    // 切换实例/组件卸载时主动取消的请求不是错误
    if (axios.isCancel(err) || err.code === 'ERR_CANCELED') {
      return Promise.reject(err);
    }
    const raw = err.response?.data?.error || err.message || '请求失败';
    showErrorOnce(typeof raw === 'string' ? raw : '请求失败');
    return Promise.reject(err);
  }
);

export default http;
