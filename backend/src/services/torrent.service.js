import instanceModel from '../models/instance.model.js';
import clientFactory from './client.factory.js';
import { CLIENT_TYPES } from '../constants.js';
import { validateTorrentLinksAsync, validateTrackerUrl } from '../utils/url-guard.js';
import { aggregateService } from './aggregate.service.js';

// 种子链接的默认出站策略：严格模式（false）会拒绝解析到内网/保留地址的 http(s) 链接，
// 防止把下载请求引到云元数据。下载器与源站都在内网时设 ALLOW_PRIVATE_OUTBOUND=true 放宽。
const ALLOW_PRIVATE_OUTBOUND = /^(1|true|yes)$/i.test(process.env.ALLOW_PRIVATE_OUTBOUND || '');

// ==================== 辅助函数 ====================

// 用户输入校验失败必须返回 400；没有 status 的 Error 会被全局处理器当成 500。
function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function attachInstanceInfo(torrents, instance) {
  return torrents.map(t => ({
    ...t,
    instanceId: instance.id,
    instanceName: instance.name,
    clientType: instance.type,
    uniqueKey: `${instance.id}:${t.hash}`,
  }));
}

function getInstanceOrThrow(instanceId) {
  if (!instanceId || typeof instanceId !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(instanceId)) {
    throw badRequest('无效的实例 ID');
  }
  const instance = instanceModel.findById(instanceId);
  if (!instance) throw Object.assign(new Error('实例不存在'), { status: 404 });
  if (instance.enabled === false) {
    const err = new Error('实例已禁用');
    err.status = 403;
    throw err;
  }
  return instance;
}

function validateHash(hash) {
  if (!hash || typeof hash !== 'string') throw badRequest('无效的哈希值');
  if (!/^[a-fA-F0-9]{40}$/.test(hash) && !/^[a-fA-F0-9]{64}$/.test(hash)) {
    throw badRequest('哈希值格式不正确');
  }
}

function validateAction(action, hashes) {
  const allowedActions = ['start', 'stop', 'remove', 'reannounce', 'verify'];
  if (!action || !allowedActions.includes(action)) {
    throw badRequest('不支持的操作');
  }
  if (!Array.isArray(hashes) || hashes.length === 0) {
    throw badRequest('至少选择一个任务');
  }
  if (!hashes.every(h => typeof h === 'string' && h.length > 0)) {
    throw badRequest('无效的任务哈希值');
  }
  hashes.forEach(h => validateHash(h));
}

function validateFileIndices(fileIndices) {
  if (!Array.isArray(fileIndices) || fileIndices.length === 0) {
    throw badRequest('请指定文件索引');
  }
  if (!fileIndices.every(i => Number.isInteger(i) && i >= 0)) {
    throw badRequest('文件索引必须为非负整数');
  }
}

async function withClient(instanceId, fn) {
  const instance = getInstanceOrThrow(instanceId);
  const client = clientFactory.getClient(instance);
  return fn(client);
}

// 种子写操作成功后必须让聚合缓存（仪表盘统计 / Tracker 统计 / 辅种 / 导航统计）
// 立即失效，否则 TTL 内页面仍显示写操作之前的旧数据。返回值原样透传，
// 保持分类 / 标签等方法既有的返回契约。
async function withClientWrite(instanceId, fn) {
  const result = await withClient(instanceId, fn);
  aggregateService.invalidateInstanceCache(instanceId);
  return result;
}

// 分类 / 标签名来自用户输入或 URL 路径段，统一做类型、长度与控制字符校验，
// 避免把对象、超长字符串或带 CR/LF 的值透传给下载器。
function validateName(value, label = '名称') {
  if (!value || typeof value !== 'string') throw badRequest(`${label}不能为空`);
  if (value.length > 100) throw badRequest(`${label}过长`);
  if (/[\r\n\0]/.test(value)) throw badRequest(`${label}包含非法字符`);
  return value;
}

// 可选的根目录白名单（逗号分隔）。设置后 savePath 必须落在其中之一；
// 未设置时保持原有宽松行为，兼容现有部署。
const ALLOWED_SAVE_ROOTS = (process.env.ALLOWED_SAVE_ROOTS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

function normalizePathForCompare(p) {
  return p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/$/, '');
}

function isValidSavePath(savePath) {
  if (!savePath || typeof savePath !== 'string') return true;
  if (savePath.includes('..')) return false;
  if (savePath.includes('\0')) return false;
  if (/[\r\n]/.test(savePath)) return false;
  // 下载器的保存目录通常是绝对路径（/downloads 或 D:\downloads），
  // 这里拒绝父目录跳转与控制字符；路径由下载器在它自己的机器上解析。
  if (ALLOWED_SAVE_ROOTS.length === 0) return true;
  const target = normalizePathForCompare(savePath);
  return ALLOWED_SAVE_ROOTS.some(root => {
    const normalizedRoot = normalizePathForCompare(root);
    return target === normalizedRoot || target.startsWith(`${normalizedRoot}/`);
  });
}

// ==================== 服务定义 ====================

const torrentService = {
  async getTorrentsForInstance(instanceId) {
    const instance = getInstanceOrThrow(instanceId);
    const torrents = await withClient(instanceId, (client) => client.getTorrents());
    return attachInstanceInfo(torrents, instance);
  },

  async getAllTorrents() {
    const instances = instanceModel.getAll();
    const enabledInstances = instances.filter(inst => inst.enabled !== false);
    if (enabledInstances.length === 0) {
      return { torrents: [], errors: [] };
    }

    const results = await Promise.all(
      enabledInstances.map(async (inst) => {
        try {
          const client = clientFactory.getClient(inst);
          const torrents = await client.getTorrents();
          return { torrents: attachInstanceInfo(torrents, inst), error: null, instance: inst };
        } catch (e) {
          const errorMessage = e.response?.data?.error || e.message || '未知错误';
          console.error(`获取实例 ${inst.name} 任务失败: ${errorMessage}`);
          return { torrents: [], error: errorMessage, instance: inst };
        }
      })
    );

    const allTorrents = results.flatMap(r => r.torrents);
    const errors = results
      .filter(r => r.error)
      .map(r => ({ instanceId: r.instance.id, instanceName: r.instance.name, message: r.error }));

    return { torrents: allTorrents, errors };
  },

  // 直连实例读取原生统计，绕过 aggregate 的所有缓存层
  async getInstanceRawStats(instanceId) {
    return withClient(instanceId, (client) => {
      if (typeof client.getRawStats !== 'function') {
        throw badRequest('客户端不支持统计查询');
      }
      return client.getRawStats();
    });
  },

  async getInstanceIncremental(instanceId) {
    const instance = getInstanceOrThrow(instanceId);
    const client = clientFactory.getClient(instance);

    let fullSync = false;
    let changedHashes; // 两个客户端分支都会赋值，else 分支直接抛错
    let removedHashes = [];

    if (instance.type === CLIENT_TYPES.TRANSMISSION) {
      changedHashes = await client.getRecentlyActiveHashes();
      // recently-active 无法推断删除，由前端定期全量同步兜底
    } else if (instance.type === CLIENT_TYPES.QBITTORRENT) {
      const syncResult = await client.getSyncMainData();
      fullSync = syncResult.fullSync;
      changedHashes = syncResult.changedHashes;
      removedHashes = syncResult.removedHashes;
    } else {
      throw badRequest('不支持的客户端类型');
    }

    return {
      fullSync,
      torrents: changedHashes.map(hash => ({ instanceId, hash })),
      removed: removedHashes.map(hash => ({ instanceId, hash })),
    };
  },

  async getTorrentFiles(instanceId, hash) {
    validateHash(hash);
    return withClient(instanceId, (client) => client.getFiles(hash));
  },

  async getTorrentTrackers(instanceId, hash) {
    validateHash(hash);
    return withClient(instanceId, (client) => client.getTrackers(hash));
  },

  async getTorrentPeers(instanceId, hash) {
    validateHash(hash);
    return withClient(instanceId, (client) => client.getPeers(hash));
  },

  async performAction(instanceId, action, hashes, deleteData) {
    validateAction(action, hashes);
    // deleteData 只接受布尔值：字符串 "false" / "0" 经 !! 转换会变成 true，
    // 导致删除种子时连带删除磁盘上的下载文件（不可逆）。
    if (deleteData !== undefined && deleteData !== null && typeof deleteData !== 'boolean') {
      throw badRequest('deleteData 必须是布尔值');
    }
    await withClientWrite(instanceId, (client) => client.action(action, hashes, deleteData === true));
    return { ok: true };
  },

  async addTorrent(instanceId, { urls, fileBuffer, savePath }) {
    if ((!urls || typeof urls !== 'string' || urls.trim() === '') && !fileBuffer) {
      throw badRequest('请提供链接或种子文件');
    }
    if (urls !== undefined && urls !== null && typeof urls !== 'string') {
      throw badRequest('链接格式无效');
    }
    if (savePath && typeof savePath !== 'string') {
      throw badRequest('保存路径格式无效');
    }
    if (savePath && !isValidSavePath(savePath)) {
      throw badRequest('保存路径不合法或不在允许的根目录内');
    }
    // 只允许 magnet / http / https，并逐条做出站目标校验（userinfo、控制字符、
    // 以及经 DNS 解析后指向内网/云元数据的域名）。校验失败必须返回 400 而非 500。
    let safeUrls;
    try {
      safeUrls = urls ? await validateTorrentLinksAsync(urls, { allowPrivate: ALLOW_PRIVATE_OUTBOUND }) : undefined;
    } catch (e) {
      throw badRequest(e.message);
    }
    await withClientWrite(instanceId, (client) =>
      client.addTorrent({ urls: safeUrls, fileBuffer, savePath })
    );
    return { ok: true };
  },

  async setFilePriority(instanceId, hash, fileIndices, priority) {
    validateHash(hash);
    validateFileIndices(fileIndices);
    if (!['skip', 'low', 'normal', 'high'].includes(priority)) {
      throw badRequest('无效的优先级');
    }
    await withClientWrite(instanceId, (client) => client.setFilePriority(hash, fileIndices, priority));
    return { ok: true };
  },

  async setFileWanted(instanceId, hash, fileIndices, wanted) {
    validateHash(hash);
    validateFileIndices(fileIndices);
    if (typeof wanted !== 'boolean') throw badRequest('wanted 必须为布尔值');
    await withClientWrite(instanceId, (client) => client.setFileWanted(hash, fileIndices, wanted));
    return { ok: true };
  },

  async setFilesOptions(instanceId, hash, fileChanges) {
    validateHash(hash);
    if (!Array.isArray(fileChanges) || fileChanges.length === 0) {
      throw badRequest('请提供要修改的文件');
    }
    for (const change of fileChanges) {
      if (!Number.isInteger(change.index) || change.index < 0) {
        throw badRequest('文件索引必须为非负整数');
      }
      if (change.priority !== undefined && !['skip', 'low', 'normal', 'high'].includes(change.priority)) {
        throw badRequest('无效的优先级');
      }
      if (change.wanted !== undefined && typeof change.wanted !== 'boolean') {
        throw badRequest('wanted 必须为布尔值');
      }
    }
    await withClientWrite(instanceId, (client) => {
      if (typeof client.setFilesOptions === 'function') {
        return client.setFilesOptions(hash, fileChanges);
      }
      throw badRequest('客户端不支持批量文件操作');
    });
    return { ok: true };
  },

  async setTorrentTags(instanceId, hash, tags) {
    validateHash(hash);
    if (!Array.isArray(tags) || !tags.every(t => typeof t === 'string')) {
      throw badRequest('标签必须为字符串数组');
    }
    await withClientWrite(instanceId, (client) => client.setTags(hash, tags));
    return { ok: true };
  },

  async setTorrentLimits(instanceId, hash, downloadLimit, uploadLimit) {
    validateHash(hash);
    if (downloadLimit !== undefined && (typeof downloadLimit !== 'number' || downloadLimit < 0)) {
      throw badRequest('下载限速必须为非负数字');
    }
    if (uploadLimit !== undefined && (typeof uploadLimit !== 'number' || uploadLimit < 0)) {
      throw badRequest('上传限速必须为非负数字');
    }
    await withClientWrite(instanceId, (client) => client.setLimits(hash, downloadLimit, uploadLimit));
    return { ok: true };
  },

  async moveTorrents(instanceId, hashes, savePath) {
    if (!Array.isArray(hashes) || hashes.length === 0) throw badRequest('请选择要移动的种子');
    if (!savePath || typeof savePath !== 'string') throw badRequest('保存路径不能为空');
    if (!isValidSavePath(savePath)) throw badRequest('保存路径不合法或不在允许的根目录内');
    hashes.forEach(validateHash);
    await withClientWrite(instanceId, (client) => {
      if (typeof client.moveTorrents !== 'function') throw badRequest('客户端不支持移动种子');
      return client.moveTorrents(hashes, savePath);
    });
    return { ok: true };
  },

  async replaceTrackers(instanceId, hashes, oldTracker, newTracker) {
    if (!Array.isArray(hashes) || hashes.length === 0) throw badRequest('请选择要修改的种子');
    hashes.forEach(validateHash);
    // oldTracker 原先完全不校验、newTracker 含 CR/LF 会向 Transmission 的 tracker_list
    // 或 qB 的 urls 参数注入额外 tracker 条目；两者统一走 URL + 控制字符校验。
    let safeOld;
    let safeNew;
    try {
      safeNew = validateTrackerUrl(newTracker, '新 tracker 地址');
      safeOld = (oldTracker === undefined || oldTracker === null || oldTracker === '')
        ? '' : validateTrackerUrl(oldTracker, '旧 tracker 地址');
    } catch (e) {
      throw badRequest(e.message);
    }
    await withClientWrite(instanceId, (client) => {
      if (typeof client.replaceTrackers !== 'function') throw badRequest('客户端不支持替换 tracker');
      return client.replaceTrackers(hashes, safeOld, safeNew);
    });
    return { ok: true };
  },

  async getCategories(instanceId) {
    return withClient(instanceId, (client) => {
      if (typeof client.getCategories !== 'function') return [];
      return client.getCategories();
    });
  },

  async createCategory(instanceId, name, savePath) {
    validateName(name, '分类名');
    // createCategory 会把 savePath 直接交给下载器，必须复用 addTorrent / moveTorrents
    // 的保存路径白名单校验，否则可借此绕过 ALLOWED_SAVE_ROOTS 写入任意目录。
    if (savePath !== undefined && savePath !== null && typeof savePath !== 'string') {
      throw badRequest('保存路径格式无效');
    }
    if (savePath && !isValidSavePath(savePath)) {
      throw badRequest('保存路径不合法或不在允许的根目录内');
    }
    return withClientWrite(instanceId, (client) => {
      if (typeof client.createCategory !== 'function') throw badRequest('客户端不支持创建分类');
      return client.createCategory(name, savePath);
    });
  },

  async renameCategory(instanceId, oldName, newName) {
    validateName(oldName, '原分类名');
    validateName(newName, '新分类名');
    return withClientWrite(instanceId, (client) => {
      if (typeof client.renameCategory !== 'function') throw badRequest('客户端不支持重命名分类');
      return client.renameCategory(oldName, newName);
    });
  },

  async deleteCategory(instanceId, name) {
    validateName(name, '分类名');
    return withClientWrite(instanceId, (client) => {
      if (typeof client.deleteCategory !== 'function') throw badRequest('客户端不支持删除分类');
      return client.deleteCategory(name);
    });
  },

  async getTags(instanceId) {
    return withClient(instanceId, (client) => {
      if (typeof client.getTags !== 'function') return [];
      return client.getTags();
    });
  },

  async createTag(instanceId, name) {
    validateName(name, '标签名');
    return withClientWrite(instanceId, (client) => {
      if (typeof client.createTag !== 'function') throw badRequest('客户端不支持创建标签');
      return client.createTag(name);
    });
  },

  async renameTag(instanceId, oldName, newName) {
    validateName(oldName, '原标签名');
    validateName(newName, '新标签名');
    return withClientWrite(instanceId, (client) => {
      if (typeof client.renameTag !== 'function') throw badRequest('客户端不支持重命名标签');
      return client.renameTag(oldName, newName);
    });
  },

  async deleteTag(instanceId, name) {
    validateName(name, '标签名');
    return withClientWrite(instanceId, (client) => {
      if (typeof client.deleteTag !== 'function') throw badRequest('客户端不支持删除标签');
      return client.deleteTag(name);
    });
  },
};

export default torrentService;
