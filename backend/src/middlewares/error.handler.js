export default function errorHandler(err, req, res, next) {
  console.error(`[${new Date().toISOString()}] ${err.name}: ${err.message}`);
  if (err.stack) {
    console.error(err.stack);
  }

  let status = err.status || 500;
  let message; // 下面的分支会覆盖所有情况，无需初始值

  if (err.isAxiosError) {
    if (err.code === 'ECONNABORTED') {
      status = 504;
      message = '连接客户端超时';
    } else if (err.response) {
      status = err.response.status || 502;
      // 尝试提取客户端返回的错误信息（安全过滤）
      const data = err.response.data;
      let clientMessage = '';
      if (typeof data === 'string' && data.trim().length < 200) {
        clientMessage = data.trim();
      } else if (data && typeof data === 'object' && data.error) {
        clientMessage = String(data.error).trim().substring(0, 200);
      }
      message = clientMessage ? `下载客户端错误：${clientMessage}` : `下载客户端请求失败 (${status})`;
    } else if (err.request) {
      status = 502;
      message = '无法连接到下载客户端';
    } else {
      status = 500;
      message = '请求下载客户端时发生错误';
    }
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = '请求数据格式错误';
  } else if (err.name === 'ValidationError') {
    status = 400;
    message = '请求参数校验失败';
  } else if (err.status && err.status >= 400 && err.status < 500) {
    message = err.message;
  } else {
    status = 500;
    message = '服务器内部错误';
  }

  res.status(status).json({ error: message });
}