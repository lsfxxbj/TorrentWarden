import instanceModel from '../models/instance.model.js';
import clientFactory from './client.factory.js';
import path from 'path';

// ==================== 辅助函数 ====================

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
    throw new Error('无效的实例 ID');
  }
  const instance = instanceModel.findById(instanceId);
  if (!instance) throw new Error('实例不存在');
  if (instance.enabled === false) {
    const err = new Error('实例已禁用');
    err.status = 403;
    throw err;
  }
  return instance;
}

function validateHash(hash) {
  if (!hash || typeof hash !== 'string') throw new Error('无效的哈希值');
  if (!/^[a-fA-F0-9]{40}$/.test(hash) && !/^[a-fA-F0-9]{64}$/.test(hash)) {
    throw new Error('哈希值格式不正确');
  }
}

function validateAction(action, hashes) {
  const allowedActions = ['start', 'stop', 'remove', 'reannounce', 'verify'];
  if (!action || !allowedActions.includes(action)) {
    throw new Error('不支持的操作');
  }
  if (!Array.isArray(hashes) || hashes.length === 0) {
    throw new Error('至少选择一个任务');
  }
  if (!hashes.every(h => typeof h === 'string' && h.length > 0)) {
    throw new Error('无效的任务哈希值');
  }
  hashes.forEach(h => validateHash(h));
}

function validateFileIndices(fileIndices) {
  if (!Array.isArray(fileIndices) || fileIndices.length === 0) {
    throw new Error('请指定文件索引');
  }
  if (!fileIndices.every(i => Number.isInteger(i) && i >= 0)) {
    throw new Error('文件索引必须为非负整数');
  }
}

async function withClient(instanceId, fn) {
  const instance = getInstanceOrThrow(instanceId);
  try {
    const client = clientFactory.getClient(instance);
    return await fn(client);
  } catch (e) {
    throw e;
  }
}

function isValidSavePath(savePath) {
  if (!savePath || typeof savePath !== 'string') return true;
  if (savePath.includes('..')) return false;
  if (savePath.includes('\0')) return false;
  if (path.isAbsolute(savePath)) return false;
  if (/^[a-zA-Z]:[\\/]/.test(savePath)) return false;
  if (/^\\\\/.test(savePath)) return false;
  return true;
}

// ==================== Transmission 删除检测快照 ====================
// 将原来的 Map 存储结构改为带时间戳的对象
const transmissionSnapshots = new Map(); // instanceId -> { hashes: Set, timestamp }
const SNAPSHOT_TTL = 10 * 60 * 1000; // 10分钟

async function updateTransmissionSnapshot(instance, activeHashes) {
  const snapshotEntry = transmissionSnapshots.get(instance.id);
  const now = Date.now();

  if (!snapshotEntry || (now - snapshotEntry.timestamp > SNAPSHOT_TTL)) {
    // 快照不存在或已过期，全量重建
    const client = clientFactory.getClient(instance);
    const torrents = await client.getTorrents();
    transmissionSnapshots.set(instance.id, {
      hashes: new Set(torrents.map(t => t.hash)),
      timestamp: now,
    });
    return [];
  }

  const snapshot = snapshotEntry.hashes;
  const removedHashes = [];
  const activeSet = new Set(activeHashes);
  snapshot.forEach(hash => {
    if (!activeSet.has(hash)) {
      removedHashes.push(hash);
    }
  });

  transmissionSnapshots.set(instance.id, {
    hashes: new Set(activeHashes),
    timestamp: now,
  });
  return removedHashes;
}

// ==================== 服务定义 ====================

const torrentService = {
  // 原有方法...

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

  // 新增：单实例增量
  async getInstanceIncremental(instanceId) {
    const instance = getInstanceOrThrow(instanceId);
    const client = clientFactory.getClient(instance);

    let fullSync = false;
    let changedHashes = [];
    let removedHashes = [];

    if (instance.type === 'transmission') {
      changedHashes = await client.getRecentlyActiveHashes();
      removedHashes =  []; // 不检测删除，依赖全量同步
    } else if (instance.type === 'qbittorrent') {
      const syncResult = await client.getSyncMainData();
      fullSync = syncResult.fullSync;
      changedHashes = syncResult.changedHashes;
      removedHashes = syncResult.removedHashes;
    } else {
      throw new Error('不支持的客户端类型');
    }

    return {
      fullSync,
      torrents: changedHashes.map(hash => ({ instanceId, hash })),
      removed: removedHashes.map(hash => ({ instanceId, hash })),
    };
  },

  // 其余方法保持不变...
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
    await withClient(instanceId, (client) => client.action(action, hashes, !!deleteData));
    return { ok: true };
  },

  async addTorrent(instanceId, { urls, fileBuffer, savePath }) {
    if ((!urls || typeof urls !== 'string' || urls.trim() === '') && !fileBuffer) {
      throw new Error('请提供链接或种子文件');
    }
    if (savePath && typeof savePath !== 'string') {
      throw new Error('保存路径格式无效');
    }
    if (savePath && !isValidSavePath(savePath)) {
      throw new Error('保存路径包含非法字符或为绝对路径');
    }
    await withClient(instanceId, (client) =>
      client.addTorrent({ urls: urls?.trim(), fileBuffer, savePath })
    );
    return { ok: true };
  },

  async setFilePriority(instanceId, hash, fileIndices, priority) {
    validateHash(hash);
    validateFileIndices(fileIndices);
    if (!['skip', 'low', 'normal', 'high'].includes(priority)) {
      throw new Error('无效的优先级');
    }
    await withClient(instanceId, (client) => client.setFilePriority(hash, fileIndices, priority));
    return { ok: true };
  },

  async setFileWanted(instanceId, hash, fileIndices, wanted) {
    validateHash(hash);
    validateFileIndices(fileIndices);
    if (typeof wanted !== 'boolean') throw new Error('wanted 必须为布尔值');
    await withClient(instanceId, (client) => client.setFileWanted(hash, fileIndices, wanted));
    return { ok: true };
  },

  async setFilesOptions(instanceId, hash, fileChanges) {
    validateHash(hash);
    if (!Array.isArray(fileChanges) || fileChanges.length === 0) {
      throw new Error('请提供要修改的文件');
    }
    for (const change of fileChanges) {
      if (!Number.isInteger(change.index) || change.index < 0) {
        throw new Error('文件索引必须为非负整数');
      }
      if (change.priority !== undefined && !['skip', 'low', 'normal', 'high'].includes(change.priority)) {
        throw new Error('无效的优先级');
      }
      if (change.wanted !== undefined && typeof change.wanted !== 'boolean') {
        throw new Error('wanted 必须为布尔值');
      }
    }
    await withClient(instanceId, (client) => {
      if (typeof client.setFilesOptions === 'function') {
        return client.setFilesOptions(hash, fileChanges);
      }
      throw new Error('客户端不支持批量文件操作');
    });
    return { ok: true };
  },

  async setTorrentTags(instanceId, hash, tags) {
    validateHash(hash);
    if (!Array.isArray(tags) || !tags.every(t => typeof t === 'string')) {
      throw new Error('标签必须为字符串数组');
    }
    await withClient(instanceId, (client) => client.setTags(hash, tags));
    return { ok: true };
  },

  async setTorrentLimits(instanceId, hash, downloadLimit, uploadLimit) {
    validateHash(hash);
    if (downloadLimit !== undefined && (typeof downloadLimit !== 'number' || downloadLimit < 0)) {
      throw new Error('下载限速必须为非负数字');
    }
    if (uploadLimit !== undefined && (typeof uploadLimit !== 'number' || uploadLimit < 0)) {
      throw new Error('上传限速必须为非负数字');
    }
    await withClient(instanceId, (client) => client.setLimits(hash, downloadLimit, uploadLimit));
    return { ok: true };
  },

  async moveTorrents(instanceId, hashes, savePath) {
    if (!Array.isArray(hashes) || hashes.length === 0) throw new Error('请选择要移动的种子');
    if (!savePath || typeof savePath !== 'string') throw new Error('保存路径不能为空');
    if (!isValidSavePath(savePath)) throw new Error('保存路径包含非法字符或为绝对路径');
    hashes.forEach(validateHash);
    await withClient(instanceId, (client) => {
      if (typeof client.moveTorrents !== 'function') throw new Error('客户端不支持移动种子');
      return client.moveTorrents(hashes, savePath);
    });
    return { ok: true };
  },

  async replaceTrackers(instanceId, hashes, oldTracker, newTracker) {
    if (!Array.isArray(hashes) || hashes.length === 0) throw new Error('请选择要修改的种子');
    if (!newTracker || typeof newTracker !== 'string') throw new Error('新 tracker 地址不能为空');
    hashes.forEach(validateHash);
    await withClient(instanceId, (client) => {
      if (typeof client.replaceTrackers !== 'function') throw new Error('客户端不支持替换 tracker');
      return client.replaceTrackers(hashes, oldTracker, newTracker);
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
    if (!name) throw new Error('分类名不能为空');
    return withClient(instanceId, (client) => {
      if (typeof client.createCategory !== 'function') throw new Error('客户端不支持创建分类');
      return client.createCategory(name, savePath);
    });
  },

  async renameCategory(instanceId, oldName, newName) {
    if (!oldName || !newName) throw new Error('分类名不能为空');
    return withClient(instanceId, (client) => {
      if (typeof client.renameCategory !== 'function') throw new Error('客户端不支持重命名分类');
      return client.renameCategory(oldName, newName);
    });
  },

  async deleteCategory(instanceId, name) {
    if (!name) throw new Error('分类名不能为空');
    return withClient(instanceId, (client) => {
      if (typeof client.deleteCategory !== 'function') throw new Error('客户端不支持删除分类');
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
    if (!name) throw new Error('标签名不能为空');
    return withClient(instanceId, (client) => {
      if (typeof client.createTag !== 'function') throw new Error('客户端不支持创建标签');
      return client.createTag(name);
    });
  },

  async renameTag(instanceId, oldName, newName) {
    if (!oldName || !newName) throw new Error('标签名不能为空');
    return withClient(instanceId, (client) => {
      if (typeof client.renameTag !== 'function') throw new Error('客户端不支持重命名标签');
      return client.renameTag(oldName, newName);
    });
  },

  async deleteTag(instanceId, name) {
    if (!name) throw new Error('标签名不能为空');
    return withClient(instanceId, (client) => {
      if (typeof client.deleteTag !== 'function') throw new Error('客户端不支持删除标签');
      return client.deleteTag(name);
    });
  },
};

export default torrentService;