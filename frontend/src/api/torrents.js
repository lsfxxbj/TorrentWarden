// api/torrents.js
import http from './http';

const enc = encodeURIComponent;

// 列表/增量接口支持可选的 axios config（用于 AbortSignal）。用 rest 参数展开，
// 不传 signal 时不会给 http.get/post 多塞一个 undefined，保持既有调用契约。
export const getTorrents = (instanceId, ...config) =>
  http.get(`/instances/${enc(instanceId)}/torrents`, ...config);
// 直连实例的原生统计，不经过项目缓存
export const getInstanceStats = (instanceId) => http.get(`/instances/${enc(instanceId)}/stats`);
export const getAllTorrents = (...config) => http.get('/torrents/all', ...config);
export const actionTorrents = (instanceId, data) => http.post(`/instances/${enc(instanceId)}/torrents/action`, data);
export const addTorrent = (instanceId, formData) =>
  http.post(`/instances/${enc(instanceId)}/torrents/add`, formData);
export const getTorrentFiles = (instanceId, hash) =>
  http.get(`/instances/${enc(instanceId)}/torrents/${enc(hash)}/files`);

export const getTorrentTrackers = (instanceId, hash) =>
  http.get(`/instances/${enc(instanceId)}/torrents/${enc(hash)}/trackers`);

export const getTorrentPeers = (instanceId, hash) =>
  http.get(`/instances/${enc(instanceId)}/torrents/${enc(hash)}/peers`);
export const setFilePriority = (instanceId, hash, data) =>
  http.post(`/instances/${enc(instanceId)}/torrents/${enc(hash)}/files/priority`, data);

export const setFileWanted = (instanceId, hash, data) =>
  http.post(`/instances/${enc(instanceId)}/torrents/${enc(hash)}/files/wanted`, data);

export const setFilesOptions = (instanceId, hash, data) =>
  http.post(`/instances/${enc(instanceId)}/torrents/${enc(hash)}/files/options`, data);

export const setTorrentTags = (instanceId, hash, tags) =>
  http.post(`/instances/${enc(instanceId)}/torrents/${enc(hash)}/tags`, { tags });

export const setTorrentLimits = (instanceId, hash, limits) =>
  http.post(`/instances/${enc(instanceId)}/torrents/${enc(hash)}/limits`, limits);

export const moveTorrents = (instanceId, data) =>
  http.post(`/instances/${enc(instanceId)}/torrents/move`, data);

export const replaceTrackers = (instanceId, data) =>
  http.post(`/instances/${enc(instanceId)}/torrents/replace-tracker`, data);

export const getCategories = (instanceId) =>
  http.get(`/instances/${enc(instanceId)}/categories`);

export const createCategory = (instanceId, data) =>
  http.post(`/instances/${enc(instanceId)}/categories`, data);

// 分类/标签名可能含 /、?、# 等字符，必须编码后再拼进路径
export const renameCategory = (instanceId, oldName, newName) =>
  http.put(`/instances/${enc(instanceId)}/categories/${enc(oldName)}`, { newName });

export const deleteCategory = (instanceId, name) =>
  http.delete(`/instances/${enc(instanceId)}/categories/${enc(name)}`);

export const getTags = (instanceId) =>
  http.get(`/instances/${enc(instanceId)}/tags`);

export const createTag = (instanceId, data) =>
  http.post(`/instances/${enc(instanceId)}/tags`, data);

export const renameTag = (instanceId, oldName, newName) =>
  http.put(`/instances/${enc(instanceId)}/tags/${enc(oldName)}`, { newName });

export const deleteTag = (instanceId, name) =>
  http.delete(`/instances/${enc(instanceId)}/tags/${enc(name)}`);

// ========== 聚合增量与统计接口 ==========

export const getAllIncremental = (...config) => http.get('/torrents/all/incremental', ...config);
export const getByHashes = (data, ...config) => http.post('/torrents/all/by-hashes', data, ...config);
export const getAggregateSummary = () => http.get('/aggregate/summary');
export const getAggregateCrossSeed = (params) =>
  http.get('/aggregate/cross-seed', { params });

export const getInstanceIncremental = (instanceId, ...config) =>
  http.get(`/instances/${enc(instanceId)}/torrents/incremental`, ...config);
