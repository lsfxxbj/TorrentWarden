import instanceModel from '../models/instance.model.js';
import clientFactory from './client.factory.js';
import { getConfig } from '../utils/config.js';

// ==================== 缓存变量 ====================
const fullTorrentsCache = new Map(); // instanceId -> { data, timestamp }
const transmissionSnapshots = new Map(); // instanceId -> { hashes: Set, timestamp }

// Summary 缓存
let summaryCache = {
  instancesData: null,
  instancesTimestamp: 0,
  instancesRefreshing: false,      // 新增
  instancesRefreshPromise: null,   // 新增
  trackerData: null,
  trackerTimestamp: 0,
  trackerRefreshing: false,
  trackerRefreshPromise: null,
};


// CrossSeed 缓存
let crossSeedCache = {
  data: [],
  total: 0,
  timestamp: 0,
  refreshing: false,
  refreshPromise: null,
};

// ==================== 辅助函数 ====================

function extractTrackerHost(tracker) {
  if (!tracker) return '';
  try {
    return new URL(tracker).hostname;
  } catch {
    return tracker;
  }
}

async function getInstanceStats(inst) {
  const client = clientFactory.getClient(inst);
  if (inst.type === 'qbittorrent') {
    const info = await client.getTransferInfo();
    return {
      id: inst.id,
      name: inst.name,
      downloadSpeed: info.dl_info_speed || 0,
      uploadSpeed: info.up_info_speed || 0,
      torrentCount: info.nb_torrents || 0,
    };
  } else if (inst.type === 'transmission') {
    const stats = await client.getSessionStats();
    return {
      id: inst.id,
      name: inst.name,
      downloadSpeed: stats.downloadSpeed || 0,
      uploadSpeed: stats.uploadSpeed || 0,
      torrentCount: stats.torrentCount || 0,
    };
  }
  return null;
}

async function getFullHashes(inst) {
  const client = clientFactory.getClient(inst);
  const torrents = await client.getTorrents();
  return torrents.map(t => t.hash);
}

async function updateTransmissionSnapshot(inst, activeHashes) {
  const snapshotEntry = transmissionSnapshots.get(inst.id);
  const now = Date.now();
  const snapshotTtl = getConfig().cache.ttl.transmissionSnapshot;

  if (!snapshotEntry || (now - snapshotEntry.timestamp > snapshotTtl)) {
    const fullHashes = await getFullHashes(inst);
    transmissionSnapshots.set(inst.id, {
      hashes: new Set(fullHashes),
      timestamp: now,
    });
    return [];
  }

  const snapshot = snapshotEntry.hashes;
  const removedHashes = [];
  const activeSet = new Set(activeHashes);
  snapshot.forEach(hash => {
    if (!activeSet.has(hash)) removedHashes.push(hash);
  });

  transmissionSnapshots.set(inst.id, {
    hashes: new Set(activeHashes),
    timestamp: now,
  });
  return removedHashes;
}

async function getFullTorrentsWithCache(inst) {
  const cacheKey = inst.id;
  const now = Date.now();
  const cached = fullTorrentsCache.get(cacheKey);
  const fullTtl = getConfig().cache.ttl.fullTorrents;

  if (cached && (now - cached.timestamp < fullTtl) && inst.enabled !== false) {
    return cached.data;
  }

  const client = clientFactory.getClient(inst);
  const torrents = await client.getTorrents();
  fullTorrentsCache.set(cacheKey, { data: torrents, timestamp: now });
  return torrents;
}

async function refreshInstanceStats() {
  const instances = instanceModel.getAll().filter(i => i.enabled);
  const stats = await Promise.all(instances.map(async inst => {
    try {
      return await getInstanceStats(inst);
    } catch (e) {
      console.warn(`获取实例 ${inst.name} 统计失败:`, e.message);
      return null;
    }
  }));
  return stats.filter(s => s !== null);
}

async function refreshTrackerStats() {
  const instances = instanceModel.getAll().filter(i => i.enabled);
  const trackers = {};

  for (const inst of instances) {
    try {
      const torrents = await getFullTorrentsWithCache(inst);
      torrents.forEach(t => {
        if (t.tracker) {
          const host = extractTrackerHost(t.tracker);
          if (!trackers[host]) trackers[host] = { host, count: 0, totalSize: 0 };
          trackers[host].count++;
          trackers[host].totalSize += t.size || 0;
        }
      });
    } catch (e) {
      console.warn(`刷新 Tracker 统计失败: ${inst.name}`, e);
    }
  }
  return Object.values(trackers);
}

async function refreshCrossSeedData() {
  const instances = instanceModel.getAll().filter(i => i.enabled);
  const groupMap = new Map();

  for (const inst of instances) {
    try {
      const torrents = await getFullTorrentsWithCache(inst);
      torrents.forEach(t => {
        const key = `${t.name}__${t.size}`;
        if (!groupMap.has(key)) {
          groupMap.set(key, {
            uniqueKey: key,
            name: t.name,
            size: t.size,
            instances: [],
            directorySet: new Set(),
          });
        }
        const group = groupMap.get(key);
        group.instances.push({
          instanceId: inst.id,
          instanceName: inst.name,
          hostLabel: inst.name || inst.id,
          progress: t.progress || 0,
          downloadSpeed: t.downloadSpeed || 0,
          uploadSpeed: t.uploadSpeed || 0,
          status: t.status,
          trackerHost: extractTrackerHost(t.tracker),
          directory: t.downloadDir || '',
        });
        if (t.downloadDir) group.directorySet.add(t.downloadDir);
      });
    } catch (e) {
      console.warn(`刷新辅种数据失败: ${inst.name}`, e);
    }
  }

  const list = [];
  groupMap.forEach(group => {
    const instances = group.instances;
    const instanceIds = new Set(instances.map(i => i.instanceId));
    list.push({
      uniqueKey: group.uniqueKey,
      name: group.name,
      size: group.size,
      instanceCount: instanceIds.size,
      directoryCount: group.directorySet.size || 1,
      seedCount: instances.length,
      instances,
      directories: [...group.directorySet],
    });
  });

  list.sort((a, b) => b.instanceCount - a.instanceCount || b.seedCount - a.seedCount);
  return list;
}

// ==================== 聚合服务 ====================
export const aggregateService = {
  async getAllIncremental() {
    const instances = instanceModel.getAll().filter(i => i.enabled);
    const results = await Promise.all(instances.map(async inst => {
      try {
        const client = clientFactory.getClient(inst);
        if (inst.type === 'transmission') {
          const activeHashes = await client.getRecentlyActiveHashes();
          return {
            instance: inst,
            changedHashes: activeHashes,
            removedHashes: [], // 不检测删除，依赖全量同步
            fullSync: false,
            error: null,
          };
        } else {
          const syncResult = await client.getSyncMainData();
          return {
            instance: inst,
            changedHashes: syncResult.changedHashes,
            removedHashes: syncResult.removedHashes,
            fullSync: syncResult.fullSync,
            error: null,
          };
        }
      } catch (e) {
        return {
          instance: inst,
          changedHashes: [],
          removedHashes: [],
          fullSync: false,
          error: e.message || '未知错误',
        };
      }
    }));

    const torrents = [];
    const removed = [];
    const errors = [];
    let fullSync = false;

    results.forEach(r => {
      if (r.error) {
        errors.push({ instanceId: r.instance.id, message: r.error });
      } else {
        if (r.fullSync) fullSync = true;
        r.changedHashes.forEach(hash => torrents.push({ instanceId: r.instance.id, hash }));
        r.removedHashes.forEach(hash => removed.push({ instanceId: r.instance.id, hash }));
      }
    });

    return { fullSync, torrents, removed, errors };
  },

  async getByHashes(items) {
    const instanceMap = new Map(instanceModel.getAll().map(i => [i.id, i]));
    const results = await Promise.all(items.map(async item => {
      const inst = instanceMap.get(item.instanceId);
      if (!inst || inst.enabled === false) return [];
      if (!Array.isArray(item.hashes) || item.hashes.length === 0) return [];

      const allTorrents = await getFullTorrentsWithCache(inst);
      const hashSet = new Set(item.hashes);
      return allTorrents
        .filter(t => hashSet.has(t.hash))
        .map(t => ({
          ...t,
          instanceId: inst.id,
          instanceName: inst.name,
          clientType: inst.type,
          uniqueKey: `${inst.id}:${t.hash}`,
        }));
    }));
    return results.flat();
  },

  async getSummary() {
    const now = Date.now();
    const instancesTtl = getConfig().cache.ttl.summaryInstances;
    const trackerTtl = getConfig().cache.ttl.summaryTracker;

    // 实例统计
    let instanceStats = summaryCache.instancesData;
    const instancesExpired = !instanceStats || (now - summaryCache.instancesTimestamp > instancesTtl);

    if (instancesExpired) {
      if (instanceStats) {
        // 后台刷新
        if (!summaryCache.instancesRefreshing) {
          summaryCache.instancesRefreshing = true;
          summaryCache.instancesRefreshPromise = refreshInstanceStats()
            .then(data => {
              summaryCache.instancesData = data;
              summaryCache.instancesTimestamp = Date.now();
            })
            .catch(e => {
              console.warn('后台刷新实例统计失败', e);
            })
            .finally(() => {
              summaryCache.instancesRefreshing = false;
              summaryCache.instancesRefreshPromise = null;
            });
        }
      } else {
        // 首次加载，同步等待
        if (!summaryCache.instancesRefreshing) {
          summaryCache.instancesRefreshing = true;
          summaryCache.instancesRefreshPromise = refreshInstanceStats()
            .then(data => {
              summaryCache.instancesData = data;
              summaryCache.instancesTimestamp = Date.now();
              return data;
            })
            .finally(() => {
              summaryCache.instancesRefreshing = false;
              summaryCache.instancesRefreshPromise = null;
            });
        }
        instanceStats = await summaryCache.instancesRefreshPromise;
      }
    }

    // Tracker 统计
    let trackers = summaryCache.trackerData;
    const trackerExpired = !trackers || (now - summaryCache.trackerTimestamp > trackerTtl);

    if (trackerExpired) {
      if (trackers) {
        if (!summaryCache.trackerRefreshing) {
          summaryCache.trackerRefreshing = true;
          summaryCache.trackerRefreshPromise = refreshTrackerStats()
            .then(data => {
              summaryCache.trackerData = data;
              summaryCache.trackerTimestamp = Date.now();
            })
            .catch(e => {
              console.warn('后台刷新 Tracker 统计失败', e);
            })
            .finally(() => {
              summaryCache.trackerRefreshing = false;
              summaryCache.trackerRefreshPromise = null;
            });
        }
      } else {
        if (!summaryCache.trackerRefreshing) {
          summaryCache.trackerRefreshing = true;
          summaryCache.trackerRefreshPromise = refreshTrackerStats()
            .then(data => {
              summaryCache.trackerData = data;
              summaryCache.trackerTimestamp = Date.now();
              return data;
            })
            .finally(() => {
              summaryCache.trackerRefreshing = false;
              summaryCache.trackerRefreshPromise = null;
            });
        }
        trackers = await summaryCache.trackerRefreshPromise;
      }
    }

    return {
      instances: instanceStats || [],
      trackers: trackers || [],
      updateTime: Math.floor(now / 1000),
    };
  },

  async getCrossSeed({ page = 1, size = 50, search = '', onlyMulti = false }) {
    const now = Date.now();
    const crossSeedTtl = getConfig().cache.ttl.crossSeed;

    if ((!crossSeedCache.data.length || now - crossSeedCache.timestamp > crossSeedTtl) &&
        !crossSeedCache.refreshing) {
      crossSeedCache.refreshing = true;
      crossSeedCache.refreshPromise = refreshCrossSeedData()
        .then(list => {
          crossSeedCache.data = list;
          crossSeedCache.total = list.length;
          crossSeedCache.timestamp = Date.now();
        })
        .catch(e => {
          console.warn('刷新辅种缓存失败', e);
        })
        .finally(() => {
          crossSeedCache.refreshing = false;
          crossSeedCache.refreshPromise = null;
        });
    }

    if (crossSeedCache.refreshPromise) {
      await crossSeedCache.refreshPromise;
    }

    const allList = crossSeedCache.data;
    let filtered = [...allList];

    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(seed => seed.name.toLowerCase().includes(q));
    }
    if (onlyMulti) {
      filtered = filtered.filter(seed => seed.instanceCount > 1);
    }

    const total = filtered.length;
    const start = (page - 1) * size;
    const paged = filtered.slice(start, start + size);

    return {
      items: paged,
      total,
      page,
      size,
    };
  },

  invalidateInstanceCache(instanceId) {
    fullTorrentsCache.delete(instanceId);
    transmissionSnapshots.delete(instanceId);
    summaryCache.trackerTimestamp = 0;
    summaryCache.instancesTimestamp = 0;
  },

  invalidateAllCache() {
    fullTorrentsCache.clear();
    transmissionSnapshots.clear();
    summaryCache.trackerData = null;
    summaryCache.trackerTimestamp = 0;
    summaryCache.instancesData = null;
    summaryCache.instancesTimestamp = 0;
    crossSeedCache.data = [];
    crossSeedCache.timestamp = 0;
  },
};