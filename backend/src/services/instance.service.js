import net from 'net';
import instanceModel from '../models/instance.model.js';
import clientFactory from './client.factory.js';
import { CLIENT_TYPES } from '../constants.js';
import { aggregateService } from './aggregate.service.js';   // 新增导入
import { isValidUrlBase } from '../utils/url-guard.js';

// 输入校验失败必须返回 400；无 status 的 Error 会被全局处理器当成 500。
function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

// 简单的主机格式验证（允许 IPv4 / IPv6 / 域名）
function isValidHost(host) {
  if (!host || typeof host !== 'string') return false;
  const value = host.trim();
  // net.isIP() 会接受带 zone 的 IPv6（如 fe80::1%eth0），但 % 在 URL 主机里需要额外编码，
  // 两个客户端目前都不处理，明确拒绝比拼接出一个连不上的 baseURL 更好。
  if (value.includes('%')) return false;
  if (net.isIP(value) === 6) return true;
  if (value.startsWith('[') && value.endsWith(']')) {
    return net.isIP(value.slice(1, -1)) === 6;
  }
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  if (ipv4Regex.test(value)) {
    return value.split('.').every(part => Number(part) >= 0 && Number(part) <= 255);
  }
  const domainRegex = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
  return domainRegex.test(value);
}

// IPv6 字面量在 URL 里必须用方括号包住，否则 `${host}:${port}` 会被解析成一串非法主机名。
// 这里统一规范化一次，存储与后续拼接都用同一个值；对已带方括号的地址保持幂等。
function normalizeHost(host) {
  const value = String(host).trim();
  if (value.startsWith('[') && value.endsWith(']')) return value;
  if (net.isIP(value) === 6) return `[${value}]`;
  return value;
}

// 连接字段校验：create / update / testConnection 共用同一套规则，
// 避免「测试连接」接口成为绕过校验的任意地址探针。
function validateConnectionFields(data) {
  const { type, host, port, username, password, useSSL, urlBase } = data;
  if (!type || ![CLIENT_TYPES.TRANSMISSION, CLIENT_TYPES.QBITTORRENT].includes(type)) {
    throw badRequest('不支持的客户端类型');
  }
  if (!host || !isValidHost(host)) {
    throw badRequest('无效的主机地址');
  }
  const portNum = Number(port);
  if (!port || isNaN(portNum) || portNum < 1 || portNum > 65535) {
    throw badRequest('端口号必须在 1-65535 之间');
  }
  if (password !== undefined && password !== null && typeof password !== 'string') {
    throw badRequest('密码格式无效');
  }
  const safeUrlBase = urlBase && typeof urlBase === 'string' ? urlBase.trim() : '';
  if (!isValidUrlBase(safeUrlBase)) {
    throw badRequest('URL 路径格式无效');
  }
  const useSSLBoolean = useSSL === true || useSSL === 'true' || useSSL === 1 || useSSL === '1';
  return {
    type,
    host: normalizeHost(host),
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
    throw badRequest('实例名称不能为空');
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

async function resolveClientVersion(inst, force = false) {
  const cached = versionCache.get(inst.id);
  // 手动刷新时绕过 TTL：否则实例恢复后，一次连接失败会把「离线」状态锁死 60 秒
  if (!force && cached && Date.now() - cached.timestamp < VERSION_TTL) return cached.version;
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
  // force=true 用于用户主动「刷新状态」：跳过版本缓存，立即重新探测每个启用实例
  async getInstancesWithVersion(force = false) {
    const instances = instanceModel.getAll();
    return Promise.all(instances.map(async (inst) => {
      const safe = { ...inst, hasPassword: !!inst.password };
      delete safe.password;
      safe.clientVersion = inst.enabled ? await resolveClientVersion(inst, force) : null;
      return safe;
    }));
  },

  async createInstance(data) {
    const validated = validateInstanceData(data);
    if (!validated.password) throw badRequest('密码不能为空');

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
    if (!isValidId(id)) throw badRequest('无效的实例 ID');
    const old = instanceModel.findById(id);
    if (!old) throw badRequest('实例不存在');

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
    if (!isValidId(id)) throw badRequest('无效的实例 ID');
    const existed = instanceModel.findById(id);
    if (!existed) throw badRequest('实例不存在');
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
    if (!isValidId(id)) throw badRequest('无效的实例 ID');
    const target = instanceModel.findById(id);
    if (!target) throw badRequest('实例不存在');
    const updated = await instanceModel.update(id, { isDefault: true });
    const safe = { ...updated, hasPassword: !!updated.password };
    delete safe.password;
    return safe;
  },

  async testConnection(data) {
    const { id, ...formData } = data;
    let config = { ...formData };

    if (id) {
      if (!isValidId(id)) throw badRequest('无效的实例 ID');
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
    // 临时客户端必须使用独立 id：若沿用真实实例 id，会先把该实例已缓存的客户端
    // （含 qB cookie / Transmission 会话）踢出缓存，导致下一次真实请求重新登录，
    // 还可能与正在进行的请求交错。时间戳 + 随机数避免同一毫秒内的测试互相覆盖。
    const testInstance = {
      id: `test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: config.name || 'test',
      ...validated,
      urlBase: validated.urlBase ||
        (validated.type === CLIENT_TYPES.TRANSMISSION ? '/transmission/rpc' : ''),
      timeout: 10000,
    };

    try {
      const client = clientFactory.getClient(testInstance);
      await client.test();
      return { ok: true };
    } finally {
      clientFactory.invalidateClient(testInstance.id);
    }
  },
};

export default instanceService;