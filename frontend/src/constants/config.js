// 客户端默认配置
export const DEFAULT_CLIENT_CONFIG = {
  transmission: {
    port: 9091,
    urlBase: '/transmission/rpc',
  },
  qbittorrent: {
    port: 8080,
    urlBase: '',
  },
};

// 表格分页选项（限制最大值 200，避免渲染压力）
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100, 200];

// 侧边栏拖拽限制
export const SIDE_NAV_MIN_WIDTH = 180;
export const SIDE_NAV_MAX_WIDTH_RATIO = 0.5;

// 详情面板高度限制
export const DETAIL_MIN_HEIGHT = 100;
export const DETAIL_COLLAPSED_HEIGHT = 25;

export const DEFAULT_SETTINGS = {
  cacheTtl: 60 * 1000,           // 前端种子列表缓存 TTL (ms)
  fullSyncInterval: 5 * 60 * 1000, // 前端全量同步间隔 (ms)
  autoRefreshInterval: 60 * 1000,  // 自动刷新间隔 (ms)
  instanceStatusRefreshInterval: 5 * 60 * 1000, // 自动刷新中实例状态刷新间隔
  pageSize: 50,
  sideNavWidth: 240,
  detailHeight: 300,
  cardMode: 'normal',
};