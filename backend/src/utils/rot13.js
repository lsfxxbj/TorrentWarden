/**
 * ROT13 混淆（不是加密）：仅替换 a-z / A-Z，数字、点、斜杠、协议符号等保持不变。
 *
 * 用途：让配置文件里的域名/tracker 不以明文直接呈现，避免被搜索引擎/代码浏览一眼看到。
 * 注意：ROT13 是自反变换（编码两次即还原），任何人都能轻松解码，绝不能当作安全措施。
 *
 * 为兼容历史明文数据并保证幂等，编码值带 `rot13:` 前缀：
 * - 读取时只有带前缀的才解码，不带前缀的按明文原样返回；
 * - 写入时统一编码并加前缀，重复编码不会叠加。
 */

const PREFIX = 'rot13:';

export function rot13(value) {
  return String(value).replace(/[a-zA-Z]/g, ch => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode((ch.charCodeAt(0) - base + 13) % 26 + base);
  });
}

// 编码单个值或数组（在写入文件前调用）
export function encodeField(value) {
  if (Array.isArray(value)) return value.map(encodeField);
  if (typeof value !== 'string' || !value) return value;
  if (value.startsWith(PREFIX)) return value; // 已编码，避免重复
  return PREFIX + rot13(value);
}

// 解码单个值或数组（在读取文件后调用）
export function decodeField(value) {
  if (Array.isArray(value)) return value.map(decodeField);
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return value; // 明文或空值
  return rot13(value.slice(PREFIX.length));
}
