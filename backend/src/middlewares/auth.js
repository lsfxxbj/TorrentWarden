import crypto from 'crypto';

function timingEqual(a, b) {
  const left = Buffer.from(String(a ?? ''), 'utf8');
  const right = Buffer.from(String(b ?? ''), 'utf8');
  if (left.length !== right.length) {
    // 长度不同时仍做一次等长比较，避免通过响应时间推断长度
    crypto.timingSafeEqual(left, left);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

function unauthorized(res, message) {
  res.set('WWW-Authenticate', 'Basic realm="TorrentWarden", charset="UTF-8"');
  return res.status(401).json({ error: message });
}

/**
 * 可选 HTTP Basic 认证：同时设置 AUTH_USER 与 AUTH_PASS 才启用。
 *
 * 选择 Basic 而不是 Bearer Token，是因为浏览器在收到 401 + WWW-Authenticate 后
 * 会自动为同源的后续请求带上凭据，前端 axios / fetch 无需任何改动。
 * 注意 Basic 凭据是 base64 明文，生产环境必须配合 HTTPS 或仅在受信任网络使用。
 *
 * 未启用时放行：请通过 127.0.0.1 绑定或反向代理限制访问（见 docker-compose.yml）。
 * /api/health 始终豁免，供容器健康检查使用。
 */
export default function authMiddleware(req, res, next) {
  const user = process.env.AUTH_USER;
  const pass = process.env.AUTH_PASS;
  if (!user && !pass) return next();
  if (req.path === '/health' || req.path === '/api/health') return next();

  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return unauthorized(res, '需要认证');

  let decoded;
  try {
    decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
  } catch {
    return unauthorized(res, '认证信息无效');
  }
  const sep = decoded.indexOf(':');
  if (sep < 0) return unauthorized(res, '认证信息无效');

  const providedUser = decoded.slice(0, sep);
  const providedPass = decoded.slice(sep + 1);
  if (!timingEqual(providedUser, user || '') || !timingEqual(providedPass, pass || '')) {
    return unauthorized(res, '认证失败');
  }
  return next();
}
