// 导航配置/数据导出：只保留真正属于配置的字段，剔除运行时统计与图标文件名。
const CONFIG_FIELDS = [
  'id', 'name', 'nickname', 'iconUrl', 'domains', 'trackers',
  'openDate', 'closeDate', 'online', 'owned', 'sortOrder', 'createdAt',
];

const STATS_FIELDS = [
  'seedCount', 'greenCount', 'redCount', 'seedSize', 'seedingTime', 'totalUploaded',
];

export function toConfigItem(item) {
  const config = {};
  for (const key of CONFIG_FIELDS) {
    if (item[key] !== undefined) config[key] = item[key];
  }
  return config;
}

export function toStatsItem(item) {
  const stats = { id: item.id };
  for (const key of STATS_FIELDS) {
    stats[key] = item[key] ?? 0;
  }
  return stats;
}

// 纯配置：可直接作为导入源，也是单站点卡片导出的格式
export function buildConfigExport(items) {
  return (Array.isArray(items) ? items : [items].filter(Boolean)).map(toConfigItem);
}

// 配置 + 统计：config 供导入还原，data 保存当前做种统计
export function buildDataExport(items, exportedAt = new Date().toISOString()) {
  const list = Array.isArray(items) ? items : [];
  return {
    type: 'navigation-data',
    exportedAt,
    config: list.map(toConfigItem),
    data: list.map(toStatsItem),
  };
}

export function downloadJson(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
