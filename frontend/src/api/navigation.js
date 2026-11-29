import http from './http';

export const getNavigation = () => http.get('/navigation');
export const createNavigation = (data) => http.post('/navigation', data);
export const importNavigationConfig = (data) => http.post('/navigation/import', data);
export const updateNavigation = (id, data) => http.put(`/navigation/${id}`, data);
export const deleteNavigation = (id) => http.delete(`/navigation/${id}`);
export const refreshNavigationStats = () => http.post('/navigation/refresh-stats'); // 新增