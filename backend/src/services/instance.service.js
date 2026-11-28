import instanceModel from '../models/instance.model.js';
import clientFactory from './client.factory.js';
import { CLIENT_TYPES } from '../constants.js';
import { aggregateService } from './aggregate.service.js';   // 新增导入
import { isValidUrlBase } from '../utils/url-guard.js';

// 简单的主机格式验证（允许IP或域名）
function isValidHost(host) {
  if (!host || typeof host !== 'string') return false;
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  if (ipv4Regex.test(host)) {
    return host.split('.').every(part => Number(part) >= 0 && Number(part) <= 255);
  }
  const domainRegex = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
  return domainRegex.test(host);
}

// 连接字段校验：create / update / testConnection 共用同一套规则，
// 避免「测试连接」接口成为绕过校验的任意地址探针。
function validateConnectionFields(data) {
  const { type, host, port, username, password, useSSL, urlBase } = data;
  if (!type || ![CLIENT_TYPES.TRANSMISSION, CLIENT_TYPES.QBITTORRENT].includes(type)) {
    throw new Error('不支持的客户端类型');
  }
  if (!host || !isValidHost(host)) {
    throw new Error('无效的主机地址');
  }
  const portNum = Number(port);
  if (!port || isNaN(portNum) || portNum < 1 || portNum > 65535) {
    throw new Error('端口号必须在 1-65535 之间');
  }
  if (password !== undefined && password !== null && typeof password !== 'string') {
    throw new Error('密码格式无效');
  }
  const safeUrlBase = urlBase && typeof urlBase === 'string' ? urlBase.trim() : '';
  if (!isValidUrlBase(safeUrlBase)) {
    throw new Error('URL 路径格式无效');
  }
  const useSSLBoolean = useSSL === true || useSSL === 'true' || useSSL === 1 || useSSL === '1';
  return {
    type,
    host: host.trim(),
    port: portNum,
    username: username || '',
    password: password || '',
    useSSL: useSSLBoolean,
    urlBase: safeUrlBase,
  };
}

function validateInstanceData(data, isUpdate = false) {
  const { name, enabled } = data;
  if (!name || typeof name !== 'string' || name.trim() === '') {
    throw new Error('实例名称不能为空');
  }
  const fields = validateConnectionFields(data);
  
  let enabledBoolean;
  if (enabled !== undefined) {
    enabledBoolean = enabled === true || enabled === 'true' || enabled === 1 || enabled === '1';
  } else {
    enabledBoolean = true;
  }

  return {
    name: name.trim(),
    ...fields,
    enabled: enabledBoolean,
  };
}

function isValidId(id) {
  return typeof id === 'string' && /^[0-9a-fA-F-]{36}$/.test(id);
}

// 版本信息带 TTL 缓存：GET /api/instances 会被前端定时轮询，
// 不应每次都对每个下载器发一次请求（甚至触发一次登录）。
const VERSION_TTL = 60 * 1000;
const versionCache = new Map();

async function resolveClientVersion(inst) {
  const cached = versionCache.get(inst.id);
  if (cached && Date.now() - cached.timestamp < VERSION_TTL) return cached.version;
  try {
    const version = await clientFactory.getClient(inst).getVersion();
    const value = version ?? null;
    versionCache.set(inst.id, { version: value, timestamp: Date.now() });
    return value;
  } catch {
    // 失败也写入缓存（带 TTL），避免实例不可达时每次轮询都等一个超时
    versionCache.set(inst.id, { version: null, timestamp: Date.now() });
    return null;
  }
}

const instanceService = {
  async getInstancesWithVersion() {
    const instances = instanceModel.getAll();
    return Promise.all(instances.map(async (inst) => {
      const safe = { ...inst, hasPassword: !!inst.password };
      delete safe.password;
      safe.clientVersion = inst.enabled ? await resolveClientVersion(inst) : null;
      return safe;
    }));
  },

  async createInstance(data) {
    const validated = validateInstanceData(data);
    if (!validated.password) throw new Error('密码不能为空');

    const newInstance = await instanceModel.create({
      ...validated,
      timeout: 10000,
      isDefault: instanceModel.count() === 0,
    });

    // 新实例无需清除聚合缓存，但可以触发刷新
    // 这里不处理，因为新实例的种子尚未被缓存过

    const safe = { ...newInstance, hasPassword: !!newInstance.password };
    delete safe.password;
    return safe;
  },

  async updateInstance(id, data) {
    if (!isValidId(id)) throw new Error('无效的实例 ID');
    const old = instanceModel.findById(id);
    if (!old) throw new Error('实例不存在');

    const patch = { ...data };

    // 关键修复：当密码为空字符串或 undefined 时，不传递密码字段，保留旧密码
    if (patch.password === '' || patch.password === undefined) {
      delete patch.password;
    }

    const merged = { ...old, ...patch };
    const validated = validateInstanceData(merged, true);

    const updated = await instanceModel.update(id, {
      ...validated,
      timeout: 10000,
      isDefault: old.isDefault || false,
    });

    clientFactory.invalidateClient(id);
    versionCache.delete(id);
    // 新增：使聚合服务中该实例的缓存失效
    aggregateService.invalidateInstanceCache(id);

    const safe = { ...updated, hasPassword: !!updated.password };
    delete safe.password;
    return safe;
  },

  async deleteInstance(id) {
    if (!isValidId(id)) throw new Error('无效的实例 ID');
    const existed = instanceModel.findById(id);
    if (!existed) throw new Error('实例不存在');
    await instanceModel.delete(id);
    clientFactory.invalidateClient(id);
    versionCache.delete(id);
    // 新增：使聚合服务中该实例的缓存失效
    aggregateService.invalidateInstanceCache(id);

    if (instanceModel.count() > 0 && !instanceModel.getAll().some(i => i.isDefault)) {
      await instanceModel.update(instanceModel.getAll()[0].id, { isDefault: true });
    }
    return { ok: true };
  },

  async setDefaultInstance(id) {
    if (!isValidId(id)) throw new Error('无效的实例 ID');
    const target = instanceModel.findById(id);
    if (!target) throw new Error('实例不存在');
    const updated = await instanceModel.update(id, { isDefault: true });
    const safe = { ...updated, hasPassword: !!updated.password };
    delete safe.password;
    return safe;
  },

  async testConnection(data) {
    const { id, ...formData } = data;
    let config = { ...formData };

    if (id) {
      if (!isValidId(id)) throw new Error('无效的实例 ID');
      const existing = instanceModel.findById(id);
      if (existing) {
        config = {
          ...existing,
          ...formData,
          password: (formData.password !== undefined && formData.password !== '')
            ? formData.password
            : existing.password,
          port: Number(formData.port !== undefined ? formData.port : existing.port),
          useSSL: formData.useSSL !== undefined ? !!formData.useSSL : !!existing.useSSL,
          urlBase: formData.urlBase !== undefined ? formData.urlBase : existing.urlBase,
        };
      }
    }

    // 与 create/update 使用同一套字段校验，避免本接口被当作任意地址的 SSRF 探针
    const validated = validateConnectionFields(config);
    const testInstance = {
      id: config.id || `test-${Date.now()}`,
      name: config.name || 'test',
      ...validated,
      urlBase: validated.urlBase ||
        (validated.type === CLIENT_TYPES.TRANSMISSION ? '/transmission/rpc' : ''),
      timeout: 10000,
    };

    try {
      clientFactory.invalidateClient(testInstance.id);
      const client = clientFactory.getClient(testInstance);
      await client.test();
      clientFactory.invalidateClient(testInstance.id);
      return { ok: true };
    } catch (e) {
      clientFactory.invalidateClient(testInstance.id);
      throw e;
    }
  },
};

export default instanceService;