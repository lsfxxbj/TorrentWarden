import http from './http';

const enc = encodeURIComponent;

export const getNavigation = () => http.get('/navigation');
export const createNavigation = (data) => http.post('/navigation', data);
export const importNavigationConfig = (data) => http.post('/navigation/import', data);
// id 来自用户输入 / 导入配置，可能含 /、?、#，必须编码后再拼进路径段
export const updateNavigation = (id, data) => http.put(`/navigation/${enc(id)}`, data);
export const deleteNavigation = (id) => http.delete(`/navigation/${enc(id)}`);
export const refreshNavigationStats = () => http.post('/navigation/refresh-stats');