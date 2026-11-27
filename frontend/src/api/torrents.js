// api/torrents.js
import http from './http';

export const getTorrents = (instanceId) => http.get(`/instances/${instanceId}/torrents`);
export const getAllTorrents = () => http.get('/torrents/all');
export const actionTorrents = (instanceId, data) => http.post(`/instances/${instanceId}/torrents/action`, data);
export const addTorrent = (instanceId, formData) =>
  http.post(`/instances/${instanceId}/torrents/add`, formData);
export const getTorrentFiles = (instanceId, hash) =>
  http.get(`/instances/${instanceId}/torrents/${hash}/files`);

export const getTorrentTrackers = (instanceId, hash) =>
  http.get(`/instances/${instanceId}/torrents/${hash}/trackers`);

export const getTorrentPeers = (instanceId, hash) =>
  http.get(`/instances/${instanceId}/torrents/${hash}/peers`);
export const setFilePriority = (instanceId, hash, data) =>
  http.post(`/instances/${instanceId}/torrents/${hash}/files/priority`, data);

export const setFileWanted = (instanceId, hash, data) =>
  http.post(`/instances/${instanceId}/torrents/${hash}/files/wanted`, data);

// 新增：批量文件操作
export const setFilesOptions = (instanceId, hash, data) =>
  http.post(`/instances/${instanceId}/torrents/${hash}/files/options`, data);

export const setTorrentTags = (instanceId, hash, tags) =>
  http.post(`/instances/${instanceId}/torrents/${hash}/tags`, { tags });

export const setTorrentLimits = (instanceId, hash, limits) =>
  http.post(`/instances/${instanceId}/torrents/${hash}/limits`, limits);

export const moveTorrents = (instanceId, data) =>
  http.post(`/instances/${instanceId}/torrents/move`, data);

export const replaceTrackers = (instanceId, data) =>
  http.post(`/instances/${instanceId}/torrents/replace-tracker`, data);

export const getCategories = (instanceId) =>
  http.get(`/instances/${instanceId}/categories`);

export const createCategory = (instanceId, data) =>
  http.post(`/instances/${instanceId}/categories`, data);

export const renameCategory = (instanceId, oldName, newName) =>
  http.put(`/instances/${instanceId}/categories/${oldName}`, { newName });

export const deleteCategory = (instanceId, name) =>
  http.delete(`/instances/${instanceId}/categories/${name}`);

export const getTags = (instanceId) =>
  http.get(`/instances/${instanceId}/tags`);

export const createTag = (instanceId, data) =>
  http.post(`/instances/${instanceId}/tags`, data);

export const renameTag = (instanceId, oldName, newName) =>
  http.put(`/instances/${instanceId}/tags/${oldName}`, { newName });

export const deleteTag = (instanceId, name) =>
  http.delete(`/instances/${instanceId}/tags/${name}`);

// ========== 新增：聚合增量与统计接口 ==========

// 聚合增量：获取所有实例的增量变化（哈希列表）
export const getAllIncremental = () => http.get('/torrents/all/incremental');

// 批量获取完整种子信息（按实例+哈希）
export const getByHashes = (data) => http.post('/torrents/all/by-hashes', data);

// 仪表盘聚合统计
export const getAggregateSummary = () => http.get('/aggregate/summary');

// 辅种聚合分页
export const getAggregateCrossSeed = (params) =>
  http.get('/aggregate/cross-seed', { params });

export const getInstanceIncremental = (instanceId) =>
  http.get(`/instances/${instanceId}/torrents/incremental`);