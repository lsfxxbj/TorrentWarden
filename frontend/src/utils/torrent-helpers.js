// 种子相关辅助函数和常量

export function extractTrackerHost(tracker) {
  if (!tracker) return null;
  try {
    const url = new URL(tracker);
    return url.hostname;
  } catch {
    return tracker;
  }
}

export function normalizePath(path) {
  if (!path) return '';
  let normalized = path.replace(/\\/g, '/');
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  if (/^[a-zA-Z]:\//.test(normalized)) {
    normalized = '/' + normalized;
  }
  if (!normalized.startsWith('/')) {
    normalized = '/' + normalized;
  }
  return normalized;
}

export const ERROR_RULES = [
  { category: "无响应", keywords: ["no response", "No Response", "无响应", "没有响应"] },
  { category: "响应错误", keywords: ["Unknown Error", "unknown error", "Unknown error", "未知错误", "响应错误"] },
  { category: "种子被删除", keywords: ["removed seed", "Removed Seed", "torrent does not exist", "种子被删除", "种子不存在"] },
  { category: "重复汇报", keywords: ["reported seed", "Reported Seed", "汇报过了", "重复汇报"] },
  { category: "服务不可用", keywords: ["service unavailable", "Service Unavailable", "服务不可用"] },
  { category: "网关错误", keywords: ["bad gateway", "Bad Gateway", "网关错误"] },
  { category: "请求频率过快", keywords: ["Request too frequent", "请求频率过快", "请求过于频繁"] },
  { category: "服务器错误", keywords: ["Server Error", "服务器错误", "服务端错误"] }
];

export function getErrorCategory(torrent) {
  if (!torrent || torrent.error === 0 || torrent.error == null) return null;
  const errMsg = (torrent.errorString || '').toLowerCase();
  for (const rule of ERROR_RULES) {
    for (const keyword of rule.keywords) {
      if (errMsg.includes(keyword.toLowerCase())) {
        return rule.category;
      }
    }
  }
  return '其他错误';
}