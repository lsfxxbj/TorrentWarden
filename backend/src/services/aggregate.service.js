import instanceModel from '../models/instance.model.js';
import clientFactory from './client.factory.js';
import { getConfig } from '../utils/config.js';

// ==================== 缓存变量 ====================
const fullTorrentsCache = new Map();     // instanceId -> { data, timestamp }
const fullTorrentsInflight = new Map(); // instanceId -> Promise，合并并发的重复拉取

// 缓存代次按实例隔离：实例 A 的写操作失效不应丢弃实例 B 仍在途的全量拉取结果。
// 全局聚合视图（summary / crossSeed）一次刷新横跨所有实例，另用一个总代次。
const instanceGenerations = new Map(); // instanceId -> number
let aggregateGeneration = 0;

function generationOf(instanceId) {
  return instanceGenerations.get(instanceId) || 0;
}

function bumpInstanceGeneration(instanceId) {
  instanceGenerations.set(instanceId, generationOf(instanceId) + 1);
}

function createEmptySummaryCache() {
  return {
    instancesData: null,
    instancesTimestamp: 0,
    instancesRefreshing: false,
    instancesRefreshPromise: null,
    instancesLastFailedAt: 0,
    instancesErrors: [],
    trackerData: null,
    trackerTimestamp: 0,
    trackerRefreshing: false,
    trackerRefreshPromise: null,
    trackerLastFailedAt: 0,
    trackerErrors: [],
  };
}

function createEmptyCrossSeedCache() {
  return { data: [], total: 0, timestamp: 0, refreshing: false, refreshPromise: null, lastFailedAt: 0, lastError: null };
}

// 下游不可用时，刷新失败后的退避时间，避免每个请求都触发一次全量拉取
const RETRY_BACKOFF_MS = 5000;

// qB 的 hashes 参数拼在 GET 请求行上，hash 过多会超出长度上限；
// 超过阈值时退化为实时全量拉取后过滤，宁可多取数据也不让查询失败。
const MAX_HASH_QUERY = 200;

let summaryCache = createEmptySummaryCache();
let crossSeedCache = createEmptyCrossSeedCache();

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
      // getTransferInfo() 返回语义字段；兼容客户端直接返回 qB 原始字段
      downloadSpeed: info.downloadSpeed ?? info.dl_info_speed ?? 0,
      uploadSpeed: info.uploadSpeed ?? info.up_info_speed ?? 0,
      torrentCount: info.torrentCount ?? info.nb_torrents ?? 0,
    };
  }
  if (inst.type === 'transmission') {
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

async function getFullTorrentsWithCache(inst) {
  const cacheKey = inst.id;
  const now = Date.now();
  const cached = fullTorrentsCache.get(cacheKey);
  const fullTtl = getConfig().cache.ttl.fullTorrents;

  if (cached && (now - cached.timestamp < fullTtl) && inst.enabled !== false) {
    return cached.data;
  }

  const pending = fullTorrentsInflight.get(cacheKey);
  if (pending) return pending;

  // 只记录本实例的代次：其它实例失效不会让这里的在途结果被丢弃
  const generation = generationOf(inst.id);
  const task = (async () => {
    const client = clientFactory.getClient(inst);
    const torrents = await client.getTorrents();
    if (generation === generationOf(inst.id)) {
      fullTorrentsCache.set(cacheKey, { data: torrents, timestamp: Date.now() });
    }
    return torrents;
  })();

  fullTorrentsInflight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    fullTorrentsInflight.delete(cacheKey);
  }
}

async function refreshInstanceStats() {
  const instances = instanceModel.getAll().filter(i => i.enabled);
  const results = await Promise.all(instances.map(async inst => {
    try {
      return { stat: await getInstanceStats(inst), instance: inst, error: null };
    } catch (e) {
      console.warn(`获取实例 ${inst.name} 统计失败:`, e.message);
      return { stat: null, instance: inst, error: e.message || '未知错误' };
    }
  }));
  return {
    stats: results.filter(r => r.stat !== null).map(r => r.stat),
    // 失败实例不再被静默 filter 掉，交给 getSummary 以 partial/errors 上报
    failed: results.filter(r => r.error).map(r => ({
      instanceId: r.instance.id,
      instanceName: r.instance.name,
      message: r.error,
    })),
  };
}

async function refreshTrackerStats() {
  const instances = instanceModel.getAll().filter(i => i.enabled);
  const results = await Promise.all(instances.map(async inst => {
    try {
      return { torrents: await getFullTorrentsWithCache(inst), instance: inst, error: null };
    } catch (e) {
      console.warn(`刷新 Tracker 统计失败: ${inst.name}`, e);
      return { torrents: [], instance: inst, error: e.message || '未知错误' };
    }
  }));

  const trackers = {};
  results.forEach(({ torrents }) => (torrents || []).forEach(t => {
    if (t.tracker) {
      const host = extractTrackerHost(t.tracker);
      if (!trackers[host]) trackers[host] = { host, count: 0, totalSize: 0 };
      trackers[host].count++;
      trackers[host].totalSize += t.size || 0;
    }
  }));
  return {
    trackers: Object.values(trackers),
    failed: results.filter(r => r.error).map(r => ({
      instanceId: r.instance.id,
      instanceName: r.instance.name,
      message: r.error,
    })),
  };
}

async function refreshCrossSeedData() {
  const instances = instanceModel.getAll().filter(i => i.enabled);
  const results = await Promise.all(instances.map(async inst => {
    try {
      return { inst, torrents: await getFullTorrentsWithCache(inst), ok: true };
    } catch (e) {
      console.warn(`刷新辅种数据失败: ${inst.name}`, e);
      return { inst, torrents: [], ok: false };
    }
  }));

  // 没有任何实例成功时抛错，避免把空列表当成功结果写入缓存、页面误显示"0 个唯一种子"
  const successCount = results.filter(r => r.ok).length;
  if (instances.length > 0 && successCount === 0) {
    throw new Error('所有实例均无法获取种子数据');
  }

  const groupMap = new Map();
  results.forEach(({ inst, torrents }) => {
    torrents.forEach(t => {
      // 按 infohash 分组：同一内容在多个实例做种时 hash 相同。
      // qB 的 hash 为小写、Transmission 的 hashString 常为大写，统一大小写后再分组，
      // 否则同一内容跨两类客户端会被拆成两组，辅种检测漏报。
      if (!t.hash) return;
      const groupKey = String(t.hash).toLowerCase();
      if (!groupMap.has(groupKey)) {
        groupMap.set(groupKey, {
          uniqueKey: t.hash,
          name: t.name,
          size: t.size,
          instances: [],
          directorySet: new Set(),
        });
      }
      const group = groupMap.get(groupKey);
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
  });

  // 二次归并：名称 + 大小相同视为同一内容（辅种场景常见同名不同 hash 的重复种子）。
  // 保留按 hash 分组的结果作为基础，再把 contentKey 相同的组合并成一条。
  const contentMap = new Map();
  groupMap.forEach(group => {
    const contentKey = `${String(group.name || '').trim().toLowerCase()}\u0000${group.size || 0}`;
    if (!contentMap.has(contentKey)) {
      contentMap.set(contentKey, {
        uniqueKey: group.uniqueKey,
        name: group.name,
        size: group.size,
        instances: [],
        directorySet: new Set(),
        hashCount: 0,
      });
    }
    const merged = contentMap.get(contentKey);
    merged.hashCount += 1;
    merged.instances.push(...group.instances);
    for (const d of group.directorySet) merged.directorySet.add(d);
  });

  const list = [];
  contentMap.forEach(group => {
    const instanceIds = new Set(group.instances.map(i => i.instanceId));
    list.push({
      uniqueKey: group.uniqueKey,
      name: group.name,
      size: group.size,
      instanceCount: instanceIds.size,
      directoryCount: group.directorySet.size || 1,
      // 种子数 = 重复种子统计数：同名同大小合并前的种子条目数（不同 hash / 不同实例都算）
      seedCount: group.hashCount,
      instances: group.instances,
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
            removedHashes: [], // recently-active 无法推断删除，由前端定期全量兜底
            fullSync: false,
            error: null,
          };
        }
        const syncResult = await client.getSyncMainData();
        return {
          instance: inst,
          changedHashes: syncResult.changedHashes,
          removedHashes: syncResult.removedHashes,
          fullSync: syncResult.fullSync,
          error: null,
        };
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

  // 供导航统计等模块复用同一份全量种子缓存，避免对下载器重复拉取
  async getTorrentsWithCache(inst) {
    return getFullTorrentsWithCache(inst);
  },

  // 按哈希查询必须直连下载器实时取数：
  // getSyncMainData 只返回变化的 hash，rid 已推进，这些 hash 不会再出现在后续增量里；
  // 若从 getFullTorrentsWithCache 的 30s 快照过滤，TTL 内新增的种子会一直查不到。
  async getByHashes(items) {
    const instanceMap = new Map(instanceModel.getAll().map(i => [i.id, i]));
    const results = await Promise.all(items.map(async item => {
      const inst = instanceMap.get(item.instanceId);
      if (!inst || inst.enabled === false) return { torrents: [], error: null };
      if (!Array.isArray(item.hashes) || item.hashes.length === 0) return { torrents: [], error: null };

      try {
        const client = clientFactory.getClient(inst);
        // 不同客户端的 hash 大小写不一致（qB 小写 / Transmission 大写），统一小写匹配
        const wanted = new Set(item.hashes.map(h => String(h).toLowerCase()));
        let torrents;
        if (item.hashes.length <= MAX_HASH_QUERY && typeof client.getTorrentsByHashes === 'function') {
          torrents = await client.getTorrentsByHashes(item.hashes);
        } else {
          // 大批量或不支持按哈希查询的客户端：实时全量拉取后过滤，不走缓存快照
          torrents = await client.getTorrents();
        }
        return {
          torrents: (torrents || [])
            .filter(t => wanted.has(String(t.hash).toLowerCase()))
            .map(t => ({
              ...t,
              instanceId: inst.id,
              instanceName: inst.name,
              clientType: inst.type,
              uniqueKey: `${inst.id}:${t.hash}`,
            })),
          error: null,
        };
      } catch (e) {
        // 单实例故障不应让整个 by-hashes 500：前端会因此回退全量，反而放大请求
        console.warn(`按哈希查询实例 ${inst.name} 失败: ${e.message}`);
        return {
          torrents: [],
          error: { instanceId: inst.id, instanceName: inst.name, message: e.message || '未知错误' },
        };
      }
    }));

    return {
      torrents: results.flatMap(r => r.torrents),
      errors: results.filter(r => r.error).map(r => r.error),
    };
  },

  async getSummary() {
    const now = Date.now();
    const instancesTtl = getConfig().cache.ttl.summaryInstances;
    const trackerTtl = getConfig().cache.ttl.summaryTracker;

    let instanceStats = summaryCache.instancesData;
    const instancesDue = !instanceStats || (now - summaryCache.instancesTimestamp > instancesTtl);
    if (instancesDue && (now - summaryCache.instancesLastFailedAt > RETRY_BACKOFF_MS)) {
      const generation = aggregateGeneration;
      if (!summaryCache.instancesRefreshing) {
        summaryCache.instancesRefreshing = true;
        const refreshPromise = refreshInstanceStats()
          .then(data => {
            if (generation !== aggregateGeneration) return undefined;
            summaryCache.instancesErrors = data.failed;
            // 全部实例失败时保留上一次成功的数据，避免页面瞬间显示「0 个实例」；
            // 部分失败仍写入成功实例的新数据，并靠 errors 标记告知前端不完整。
            if (data.stats.length > 0 || !summaryCache.instancesData) {
              summaryCache.instancesData = data.stats;
              summaryCache.instancesTimestamp = Date.now();
            }
            return summaryCache.instancesData;
          })
          .catch(e => {
            console.warn('刷新实例统计失败', e);
            summaryCache.instancesLastFailedAt = Date.now();
          })
          .finally(() => {
            // invalidateInstanceCache 只递增代次、不重建缓存对象，这里必须无条件清理标志位，
            // 否则刷新标志会永远卡在 true 导致后续不再刷新；用 Promise 身份避免误清新一轮刷新
            if (summaryCache.instancesRefreshPromise === refreshPromise) {
              summaryCache.instancesRefreshing = false;
              summaryCache.instancesRefreshPromise = null;
            }
          });
        summaryCache.instancesRefreshPromise = refreshPromise;
      }
      // 首次加载同步等待；已有数据则后台刷新并立即返回旧值
      if (!instanceStats) {
        instanceStats = await summaryCache.instancesRefreshPromise;
      }
    }

    let trackers = summaryCache.trackerData;
    const trackersDue = !trackers || (now - summaryCache.trackerTimestamp > trackerTtl);
    if (trackersDue && (now - summaryCache.trackerLastFailedAt > RETRY_BACKOFF_MS)) {
      const generation = aggregateGeneration;
      if (!summaryCache.trackerRefreshing) {
        summaryCache.trackerRefreshing = true;
        const refreshPromise = refreshTrackerStats()
          .then(data => {
            if (generation !== aggregateGeneration) return undefined;
            summaryCache.trackerErrors = data.failed;
            if (data.trackers.length > 0 || !summaryCache.trackerData) {
              summaryCache.trackerData = data.trackers;
              summaryCache.trackerTimestamp = Date.now();
            }
            return summaryCache.trackerData;
          })
          .catch(e => {
            console.warn('刷新 Tracker 统计失败', e);
            summaryCache.trackerLastFailedAt = Date.now();
          })
          .finally(() => {
            if (summaryCache.trackerRefreshPromise === refreshPromise) {
              summaryCache.trackerRefreshing = false;
              summaryCache.trackerRefreshPromise = null;
            }
          });
        summaryCache.trackerRefreshPromise = refreshPromise;
      }
      if (!trackers) {
        trackers = await summaryCache.trackerRefreshPromise;
      }
    }

    const dataTime = Math.max(summaryCache.instancesTimestamp, summaryCache.trackerTimestamp);
    const errors = [...(summaryCache.instancesErrors || []), ...(summaryCache.trackerErrors || [])];
    return {
      instances: instanceStats || [],
      trackers: trackers || [],
      updateTime: dataTime ? Math.floor(dataTime / 1000) : Math.floor(now / 1000),
      // 让前端区分「数据完整」与「部分实例不可达」，不再把失败伪装成全 0
      partial: errors.length > 0,
      errors,
    };
  },

  async getCrossSeed({ page = 1, size = 50, search = '', onlyMulti = false }) {
    const now = Date.now();
    const crossSeedTtl = getConfig().cache.ttl.crossSeed;

    // timestamp === 0 表示从未刷新；失败后短时间内退避，避免下游故障时请求风暴
    const needsRefresh = (crossSeedCache.timestamp === 0 ||
      (now - crossSeedCache.timestamp > crossSeedTtl)) &&
      (now - crossSeedCache.lastFailedAt > RETRY_BACKOFF_MS);
    if (needsRefresh && !crossSeedCache.refreshing) {
      const generation = aggregateGeneration;
      crossSeedCache.refreshing = true;
      const refreshPromise = refreshCrossSeedData()
        .then(list => {
          if (generation !== aggregateGeneration) return;
          crossSeedCache.data = list;
          crossSeedCache.total = list.length;
          crossSeedCache.timestamp = Date.now();
          crossSeedCache.lastError = null;
        })
        .catch(e => {
          // 旧代次的失败不应给新代次种下退避窗口：失效后我们会立即重刷，
          // 若这里无条件写入 lastFailedAt，新请求会被 5s 退避挡住而继续返回旧数据。
          if (generation !== aggregateGeneration) return;
          console.warn('刷新辅种缓存失败', e);
          crossSeedCache.lastFailedAt = Date.now();
          crossSeedCache.lastError = e.message || '刷新失败';
        })
        .finally(() => {
          // 同 getSummary：代次变化时不能跳过标志位清理，否则 refreshing 永久卡住
          if (crossSeedCache.refreshPromise === refreshPromise) {
            crossSeedCache.refreshing = false;
            crossSeedCache.refreshPromise = null;
          }
        });
      crossSeedCache.refreshPromise = refreshPromise;
    }

    // 已有数据时立即返回旧值，后台刷新不阻塞请求（stale-while-revalidate）
    if (crossSeedCache.timestamp === 0 && crossSeedCache.refreshPromise) {
      await crossSeedCache.refreshPromise;
    }

    let filtered = [...crossSeedCache.data];
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(seed => String(seed.name || '').toLowerCase().includes(q));
    }
    if (onlyMulti) {
      filtered = filtered.filter(seed => seed.instanceCount > 1);
    }

    const total = filtered.length;
    const start = (page - 1) * size;
    // error 让前端区分"真的没有数据"与"刷新失败"，避免误显示"0 个唯一种子"
    return {
      items: filtered.slice(start, start + size),
      total,
      page,
      size,
      error: crossSeedCache.lastError,
    };
  },

  invalidateInstanceCache(instanceId) {
    // 只推进本实例的代次：其它实例正在进行的全量拉取仍可写回自己的缓存
    bumpInstanceGeneration(instanceId);
    aggregateGeneration++;
    fullTorrentsCache.delete(instanceId);
    fullTorrentsInflight.delete(instanceId);
    summaryCache.trackerTimestamp = 0;
    summaryCache.instancesTimestamp = 0;
    // generation 已变，在途刷新的结果会被 .then 丢弃；若不同步释放刷新标志，
    // 下一个 getSummary 会误以为仍在刷新而直接返回旧统计，写操作后的统计就不会更新。
    // 旧刷新的 .finally 通过 Promise 身份比对，不会误清新一轮刷新的标志。
    summaryCache.instancesRefreshing = false;
    summaryCache.instancesRefreshPromise = null;
    summaryCache.trackerRefreshing = false;
    summaryCache.trackerRefreshPromise = null;
    summaryCache.instancesLastFailedAt = 0;
    summaryCache.trackerLastFailedAt = 0;
    // 辅种缓存也必须失效：否则实例更新/删除后，TTL 内仍会返回含已删除实例的旧数据。
    // aggregateGeneration++ 只会丢弃在途刷新的结果，不会触发新一轮刷新，因此这里显式重置。
    crossSeedCache.timestamp = 0;
    crossSeedCache.lastFailedAt = 0;
    crossSeedCache.lastError = null;
    // 在途刷新的代次已失效，其结果会被 .then 丢弃；同时释放标志位，让下一次请求
    // 立即启动新一轮刷新。旧刷新的 .finally 因 Promise 身份不再匹配，不会误清新标志。
    crossSeedCache.refreshing = false;
    crossSeedCache.refreshPromise = null;
  },

  invalidateAllCache() {
    // 实例配置变更会影响所有实例：递增每个已知实例的代次，让所有在途拉取结果失效。
    // 不能简单 clear()：清空后代次回到 0，原本按 0 发出的在途任务反而会被判为有效。
    const ids = new Set([
      ...instanceGenerations.keys(),
      ...instanceModel.getAll().map(inst => inst.id),
    ]);
    for (const id of ids) bumpInstanceGeneration(id);
    aggregateGeneration++;
    fullTorrentsCache.clear();
    fullTorrentsInflight.clear();
    summaryCache = createEmptySummaryCache();
    crossSeedCache = createEmptyCrossSeedCache();
  },
};
