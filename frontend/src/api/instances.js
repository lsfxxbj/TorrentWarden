// api/instances.js
import http from './http';

export const getInstances = () => http.get('/instances');
export const createInstance = (data) => http.post('/instances', data);
export const updateInstance = (id, data) => http.put(`/instances/${id}`, data);
export const deleteInstance = (id) => http.delete(`/instances/${id}`);
export const setDefaultInstance = (id) => http.post(`/instances/${id}/set-default`);
export const testInstance = (data) => http.post('/instances/test', data);