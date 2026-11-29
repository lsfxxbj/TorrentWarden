export const CLIENT_TYPES = {
  TRANSMISSION: 'transmission',
  QBITTORRENT: 'qbittorrent',
};

// 能力矩阵：Transmission 没有分类概念，分类管理入口仅对 qBittorrent 开放。
export function supportsCategories(type) {
  return type === CLIENT_TYPES.QBITTORRENT;
}