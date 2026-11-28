// api/torrents.js
import http from './http';

const enc = encodeURIComponent;

export const getTorrents = (instanceId) => http.get(`/instances/${instanceId}/torrents`);
// 直连实例的原生统计，不经过项目缓存
export const getInstanceStats = (instanceId) => http.get(`/instances/${instanceId}/stats`);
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

// 分类/标签名可能含 /、?、# 等字符，必须编码后再拼进路径
export const renameCategory = (instanceId, oldName, newName) =>
  http.put(`/instances/${instanceId}/categories/${enc(oldName)}`, { newName });

export const deleteCategory = (instanceId, name) =>
  http.delete(`/instances/${instanceId}/categories/${enc(name)}`);

export const getTags = (instanceId) =>
  http.get(`/instances/${instanceId}/tags`);

export const createTag = (instanceId, data) =>
  http.post(`/instances/${instanceId}/tags`, data);

export const renameTag = (instanceId, oldName, newName) =>
  http.put(`/instances/${instanceId}/tags/${enc(oldName)}`, { newName });

export const deleteTag = (instanceId, name) =>
  http.delete(`/instances/${instanceId}/tags/${enc(name)}`);

// ========== 聚合增量与统计接口 ==========

export const getAllIncremental = () => http.get('/torrents/all/incremental');
export const getByHashes = (data) => http.post('/torrents/all/by-hashes', data);
export const getAggregateSummary = () => http.get('/aggregate/summary');
export const getAggregateCrossSeed = (params) =>
  http.get('/aggregate/cross-seed', { params });

export const getInstanceIncremental = (instanceId) =>
  http.get(`/instances/${instanceId}/torrents/incremental`);
