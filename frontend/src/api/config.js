import http from './http';

export const getAppConfig = () => http.get('/config');
export const updateAppConfig = (data) => http.put('/config', data);