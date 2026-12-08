import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ElMessage } from 'element-plus';
import http from '../src/api/http.js';

const originalAdapter = http.defaults.adapter;

function adapterReturning(data, status = 200) {
  return async config => ({ data, status, statusText: 'OK', headers: {}, config });
}

function adapterFailing({ status, code, data } = {}) {
  return async config => {
    const err = new Error(`request failed (${status ?? code})`);
    err.config = config;
    if (status !== undefined) err.response = { status, data: data ?? {} };
    if (code) err.code = code;
    throw err;
  };
}

describe('http 响应拦截器', () => {
  beforeEach(() => {
    vi.spyOn(ElMessage, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    http.defaults.adapter = originalAdapter;
    vi.restoreAllMocks();
  });

  it('成功响应只解包 data，不弹错误', async () => {
    http.defaults.adapter = adapterReturning({ ok: 1 });
    await expect(http.get('/ok')).resolves.toEqual({ ok: 1 });
    expect(ElMessage.error).not.toHaveBeenCalled();
  });

  it('按状态码区分 401 与 403', async () => {
    http.defaults.adapter = adapterFailing({ status: 401 });
    await expect(http.get('/auth-401')).rejects.toThrow();
    expect(ElMessage.error).toHaveBeenCalledWith('登录状态已失效，请重新登录');

    http.defaults.adapter = adapterFailing({ status: 403 });
    await expect(http.get('/auth-403')).rejects.toThrow();
    expect(ElMessage.error).toHaveBeenCalledWith('没有权限执行该操作');
  });

  it('无响应时区分超时与网络中断', async () => {
    http.defaults.adapter = adapterFailing({ code: 'ECONNABORTED' });
    await expect(http.get('/timeout-case')).rejects.toThrow();
    expect(ElMessage.error).toHaveBeenCalledWith('请求超时，请检查服务是否可达');

    http.defaults.adapter = adapterFailing({ code: 'ERR_NETWORK' });
    await expect(http.get('/offline-case')).rejects.toThrow();
    expect(ElMessage.error).toHaveBeenCalledWith('网络连接失败，请检查服务是否可达');
  });

  it('业务错误透传后端 error 字段，5xx 给出服务异常提示', async () => {
    http.defaults.adapter = adapterFailing({ status: 400, data: { error: '保存路径不合法' } });
    await expect(http.get('/bad-request-case')).rejects.toThrow();
    expect(ElMessage.error).toHaveBeenCalledWith('保存路径不合法');

    http.defaults.adapter = adapterFailing({ status: 500 });
    await expect(http.get('/server-error-case')).rejects.toThrow();
    expect(ElMessage.error).toHaveBeenCalledWith('服务异常（500），请稍后重试');
  });

  it('主动取消的请求不弹提示', async () => {
    http.defaults.adapter = async config => {
      const err = new Error('canceled');
      err.config = config;
      err.code = 'ERR_CANCELED';
      throw err;
    };
    await expect(http.get('/canceled-case')).rejects.toThrow();
    expect(ElMessage.error).not.toHaveBeenCalled();
  });

  it('相同接口+状态在窗口期内只提示一次，不同接口互不吞掉', async () => {
    http.defaults.adapter = adapterFailing({ status: 500 });
    await expect(http.get('/dedup-a')).rejects.toThrow();
    await expect(http.get('/dedup-a')).rejects.toThrow();
    expect(ElMessage.error).toHaveBeenCalledTimes(1);

    await expect(http.get('/dedup-b')).rejects.toThrow();
    expect(ElMessage.error).toHaveBeenCalledTimes(2, '按 status+method+url 去重，不同接口各自提示');
  });
});
