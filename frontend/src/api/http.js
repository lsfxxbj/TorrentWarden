import axios from 'axios';
import { ElMessage } from 'element-plus';

const http = axios.create({
  baseURL: '/api',
  timeout: 15000,
});

// 同一「接口 + 状态码」在窗口期内只提示一次：定时轮询、并发请求、批量操作
// 都会反复产生相同错误。旧实现按消息文本去重，会把不同接口、不同状态的相同
// 文案互相吞掉，也会因为文案里带动态实例名 / id 而完全失效。
const DEDUP_WINDOW_MS = 3000;
const MAX_TRACKED_ERRORS = 200;
const recentErrors = new Map();

function errorKey(err) {
  const status = err.response?.status ?? 'network';
  const method = String(err.config?.method || 'request').toUpperCase();
  const url = err.config?.url || 'unknown';
  return `${status}:${method}:${url}`;
}

function showErrorOnce(key, message) {
  const now = Date.now();
  // 先淘汰过期项；异常接口较多时限制表大小，避免长期驻留内存中
  if (recentErrors.size > MAX_TRACKED_ERRORS) recentErrors.clear();
  for (const [k, ts] of recentErrors) {
    if (now - ts >= DEDUP_WINDOW_MS) recentErrors.delete(k);
  }
  if (recentErrors.has(key)) return;
  recentErrors.set(key, now);
  ElMessage.error(message);
}

// 按状态码 / 错误类型分支，而不是把所有失败都塞进同一句 err.message。
// 认证、网络中断、服务异常各自的处置动作不同，提示必须能区分。
function resolveMessage(err) {
  const status = err.response?.status;
  if (status === 401) return '登录状态已失效，请重新登录';
  if (status === 403) return '没有权限执行该操作';
  if (!err.response) {
    // 无响应对象 = 网络中断 / 连接被拒 / 超时，不是业务错误
    if (err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '')) {
      return '请求超时，请检查服务是否可达';
    }
    return '网络连接失败，请检查服务是否可达';
  }
  const raw = err.response.data?.error;
  if (typeof raw === 'string' && raw.trim()) return raw;
  if (status >= 500) return `服务异常（${status}），请稍后重试`;
  return err.message || '请求失败';
}

http.interceptors.response.use(
  (res) => res.data,
  (err) => {
    // 切换实例 / 组件卸载时主动取消的请求不是错误，也不该弹提示
    if (axios.isCancel(err) || err.code === 'ERR_CANCELED') {
      return Promise.reject(err);
    }
    showErrorOnce(errorKey(err), resolveMessage(err));
    return Promise.reject(err);
  }
);

export default http;
