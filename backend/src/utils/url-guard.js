import dns from 'dns/promises';
import net from 'net';

/**
 * 出站 URL 防护。
 *
 * 注意：本项目的主要用途就是连接局域网内的下载器，因此「实例连接」不做公网限制
 * （那是产品功能），其 SSRF 风险由「认证 + 复用连接字段校验」来堵。
 * 这里限制的是「用户直接提供的远程 URL」：图标下载、种子链接等。
 */

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(p => !Number.isInteger(p) || p < 0 || p > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;      // 100.64.0.0/10 CGNAT
  if (a === 169 && b === 254) return true;                 // link-local，含云元数据
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;                   // 192.0.0.0/24、192.0.2.0/24
  if (a === 198 && (b === 18 || b === 19)) return true;    // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true;     // 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return true;      // 203.0.113.0/24
  if (a >= 224) return true;                               // 组播 / 保留 / 广播
  return false;
}

function isPrivateIpv6(ip) {
  const lower = String(ip).toLowerCase().split('%')[0];
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  if (lower === '::' || lower === '::1') return true;
  if (/^f[cd]/.test(lower)) return true;                   // fc00::/7 唯一本地
  if (/^fe[89ab]/.test(lower)) return true;                // fe80::/10 link-local
  if (/^ff/.test(lower)) return true;                      // 组播
  if (/^2001:db8/.test(lower)) return true;                // 文档保留
  return false;
}

export function isPrivateAddress(ip) {
  const normalized = String(ip || '').toLowerCase();
  if (net.isIPv4(normalized)) return isPrivateIpv4(normalized);
  if (net.isIPv6(normalized)) return isPrivateIpv6(normalized);
  return true; // 无法识别的一律按不安全处理
}

// 只接受 http/https，拒绝 userinfo（user:pass@host 形式的注入）
export function parseOutboundUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  return url;
}

/**
 * 校验目标为公网地址。解析后的每个 IP 都必须通过检查，
 * 防止用域名指向内网 / 云元数据。DNS 重绑定需在代理层进一步防护。
 */
export async function assertPublicTarget(rawUrl, { allowPrivate = false } = {}) {
  const url = parseOutboundUrl(rawUrl);
  if (!url) throw new Error('仅支持 http/https 链接，且不允许包含用户名密码');
  if (allowPrivate) return url;

  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  let addresses;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`无法解析目标主机: ${hostname}`);
  }
  if (!addresses.length) throw new Error(`无法解析目标主机: ${hostname}`);
  for (const { address } of addresses) {
    if (isPrivateAddress(address)) {
      throw new Error(`目标地址不允许为内网或保留地址: ${hostname}`);
    }
  }
  return url;
}

/**
 * axios 的 beforeRedirect 是同步钩子：逐跳校验协议、字面量 IP 与凭据，
 * 防止 302 把请求带到内网。域名形式的重绑定由代理层兜底。
 */
export function assertRedirectTarget(options) {
  const protocol = options.protocol || 'http:';
  if (protocol !== 'http:' && protocol !== 'https:') throw new Error('重定向协议不被允许');
  const host = String(options.hostname || options.host || '');
  if (!host) throw new Error('重定向目标缺失主机');
  const bare = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bare) && isPrivateAddress(bare)) {
    throw new Error('重定向目标不允许为内网地址');
  }
  if (options.auth) throw new Error('重定向不允许包含凭据');
}

// 种子链接：只允许 magnet / http / https，拒绝 userinfo、控制字符与任意其他协议。
// 同步版本只能识别「字面量 IP」是否内网；域名是否指向内网 / 云元数据需要 DNS 解析，
// 由下面的 validateTorrentLinksAsync 接 assertPublicTarget 完成。
// allowPrivate=true 用于「下载器与源站都在内网」的部署，由环境变量开关控制。
export function validateTorrentLinks(urls, { allowPrivate = false } = {}) {
  const lines = String(urls || '').split('\n').map(s => s.trim()).filter(Boolean);
  for (const line of lines) {
    if (/^magnet:/i.test(line)) continue;
    if (!/^https?:\/\//i.test(line)) throw new Error('链接仅支持 http/https/magnet 协议');
    if (/[\r\0]/.test(line)) throw new Error('链接包含非法控制字符');
    if (/^https?:\/\/[^/]*@/i.test(line)) throw new Error('链接不允许包含用户名密码');
    if (allowPrivate) continue;
    let parsed;
    try {
      parsed = new URL(line);
    } catch {
      throw new Error('链接格式无效');
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && isPrivateAddress(host)) {
      throw new Error(`链接目标不允许为内网或保留地址: ${host}`);
    }
  }
  return lines.join('\n');
}

/**
 * 种子链接的严格校验：在同步格式校验之上，逐条走 assertPublicTarget 做 DNS 解析，
 * 防止用域名把下载请求引到内网 / 云元数据（169.254.169.254）。
 * allowPrivate=true 时只保留格式校验，兼容纯内网部署。
 */
export async function validateTorrentLinksAsync(urls, { allowPrivate = false } = {}) {
  const normalized = validateTorrentLinks(urls, { allowPrivate: true });
  for (const line of normalized.split('\n').filter(Boolean)) {
    if (/^magnet:/i.test(line)) continue;
    await assertPublicTarget(line, { allowPrivate });
  }
  return normalized;
}

// Tracker 地址会被拼进 Transmission 的 tracker_list（换行即新条目）或 qB 的 urls
// 参数（CR/LF 可注入额外 tracker），必须逐条做协议白名单 + 控制字符校验。
// BT tracker 除 http/https 外还常用 udp，不能套用导航站点「仅 http/https」的规则。
const TRACKER_PROTOCOLS = new Set(['http:', 'https:', 'udp:']);

export function validateTrackerUrl(value, label = 'tracker 地址') {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label}不能为空`);
  }
  const raw = value.trim();
  if (/[\r\n\0]/.test(raw)) {
    throw new Error(`${label}不能包含换行符或控制字符`);
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${label}格式无效`);
  }
  if (!TRACKER_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`${label}仅支持 http/https/udp 协议`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label}不允许包含用户名密码`);
  }
  return raw;
}

// urlBase 会直接拼进 baseURL，必须是干净的路径片段
export function isValidUrlBase(urlBase) {
  if (!urlBase) return true;
  if (typeof urlBase !== 'string') return false;
  if (!urlBase.startsWith('/')) return false;
  if (urlBase.includes('://') || /[\r\n\\@]/.test(urlBase)) return false;
  return true;
}
