export function formatSize(bytes) {
  if (!bytes && bytes !== 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

export function formatSpeed(bytesPerSec) {
  if (!bytesPerSec) return '0 B/s';
  return formatSize(bytesPerSec) + '/s';
}

export function formatRatio(ratio, precision = 2) {
  if (ratio == null || isNaN(ratio) || ratio <= 0) return '0.00';
  const multiplier = Math.pow(10, precision);
  const minUnit = 1 / multiplier;
  if (ratio < minUnit) return minUnit.toFixed(precision);
  return ratio.toFixed(precision);
}

export function formatDate(timestamp) {
  if (!timestamp) return '-';
  const date = new Date(timestamp * 1000);
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return '-';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}天 ${hours}小时`;
  if (hours > 0) return `${hours}小时 ${minutes}分`;
  return `${minutes}分钟`;
}

export function formatLimit(limit) {
  if (!limit || limit <= 0) return '不限速';
  return formatSpeed(limit);
}

/**
 * 格式化为整数大小（用于侧边栏统计等紧凑显示）
 * 最大显示 4 位数字，不足 4 位时前面补非换行空格，保持对齐
 */
export function formatSizeInt(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let value = bytes > 0 ? bytes : 0;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  const rounded = Math.round(value);
  const numStr = String(rounded).padStart(4, '\u00A0');
  // 单位部分也右对齐到 2 字符宽，不足补非换行空格，使总长度一致
  const unitStr = units[unitIndex].padStart(2, '\u00A0');
  return `${numStr}\u00A0${unitStr}`;
}