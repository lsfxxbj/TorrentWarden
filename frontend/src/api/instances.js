// api/instances.js
import http from './http';

export const getInstances = () => http.get('/instances');
// 手动刷新状态：让后端立即重新探测实例，不等待版本缓存 TTL
export const getInstancesFresh = () => http.get('/instances', { params: { refresh: 1 } });
export const createInstance = (data) => http.post('/instances', data);
export const updateInstance = (id, data) => http.put(`/instances/${id}`, data);
export const deleteInstance = (id) => http.delete(`/instances/${id}`);
export const setDefaultInstance = (id) => http.post(`/instances/${id}/set-default`);
export const testInstance = (data) => http.post('/instances/test', data);