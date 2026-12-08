import instanceModel from '../models/instance.model.js';
import navigationModel from '../models/navigation.model.js';
import { aggregateService } from './aggregate.service.js';

// 内存缓存：导航项ID -> 统计数据
const statsCache = new Map();

// 从 tracker URL / 域名提取主机名。
// 与 navigation.model.js 的 toAbsoluteUrl 保持一致：裸域名先补 scheme，
// 否则 new URL('example.com') 会抛错并被静默忽略，导致统计永远匹配不上。
function extractHost(url) {
  if (!url) return null;
  const raw = String(url).trim();
  if (!raw) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    return new URL(candidate).hostname;
  } catch {
    return raw;
  }
}

function normalizeHost(host) {
  return String(host || '').replace(/^www\./, '');
}

// 计算并刷新统计数据，返回合并后的导航列表（不写入文件）
// 并发调用合并为一次，避免重复把所有实例的种子全量拉一遍。
let statsRefreshPromise = null;

// 最近一次刷新的元信息：让前端区分「完整刷新 / 部分实例失败 / 全部实例失败」，
// 不再把所有实例不可达伪装成一份全 0 的「成功统计」。
let lastRefreshMeta = { partial: false, allFailed: false, errors: [], updatedAt: 0 };

export function getNavigationStatsMeta() {
  return { ...lastRefreshMeta, errors: [...lastRefreshMeta.errors] };
}

export async function refreshNavigationStats() {
  if (statsRefreshPromise) return statsRefreshPromise;
  statsRefreshPromise = doRefreshNavigationStats()
    .finally(() => { statsRefreshPromise = null; });
  return statsRefreshPromise;
}

async function doRefreshNavigationStats() {
  const instances = instanceModel.getAll().filter(i => i.enabled !== false);
  const navigationItems = navigationModel.getAll();

  const newStats = new Map();
  // 倒排索引：规范化 host -> 命中的导航项统计对象。
  // 原实现对每个种子遍历全部导航项并反复 new URL()，是 O(种子数 × 导航项数)。
  const statsByHost = new Map();

  for (const item of navigationItems) {
    const stat = {
      seedCount: 0,
      greenCount: 0, // 正常种子（status !== 'error'）
      redCount: 0,   // 错误/警告种子（status === 'error'）
      seedSize: 0,
      seedingTime: 0,
      totalUploaded: 0,
    };
    newStats.set(item.id, stat);

    // 同一导航项的多个域名/tracker 规范化后可能重复，用 Set 去重保证一个种子只计一次
    const hosts = new Set();
    for (const domain of (Array.isArray(item.domains) ? item.domains : [])) {
      const host = extractHost(domain);
      if (host) hosts.add(normalizeHost(host));
    }
    for (const tracker of (Array.isArray(item.trackers) ? item.trackers : [])) {
      const host = extractHost(tracker);
      if (host) hosts.add(normalizeHost(host));
    }
    for (const host of hosts) {
      if (!statsByHost.has(host)) statsByHost.set(host, []);
      statsByHost.get(host).push(stat);
    }
  }

  let successCount = 0;
  const failed = [];
  for (const inst of instances) {
    try {
      // 复用聚合层的全量种子缓存，避免同一批种子被重复拉取
      const torrents = await aggregateService.getTorrentsWithCache(inst);
      successCount++;

      for (const torrent of torrents) {
        const trackerHost = extractHost(torrent.tracker);
        if (!trackerHost) continue;
        const stats = statsByHost.get(normalizeHost(trackerHost));
        if (!stats) continue;
        for (const stat of stats) {
          stat.seedCount += 1;
          if (torrent.status === 'error') stat.redCount += 1;
          else stat.greenCount += 1;
          stat.seedSize += torrent.size || 0;
          stat.seedingTime += torrent.seedingTime || 0;
          stat.totalUploaded += torrent.uploaded || 0;
        }
      }
    } catch (e) {
      console.warn(`刷新导航统计失败，实例 ${inst.name}: ${e.message}`);
      failed.push({ instanceId: inst.id, instanceName: inst.name, message: e.message || '未知错误' });
    }
  }

  const allFailed = instances.length > 0 && successCount === 0;
  // 所有实例都不可达时绝不覆盖缓存：旧实现 statsCache.clear() + 全 0 + updatedAt
  // 会让页面「刷新成功」出一份空的假统计，上一次的有效数据也随之永久丢失。
  if (!allFailed) {
    // 更新内存缓存，并移除已不存在的导航项条目
    statsCache.clear();
    for (const [id, stat] of newStats.entries()) {
      statsCache.set(id, {
        ...stat,
        updatedAt: Date.now(),
      });
    }
  }
  lastRefreshMeta = {
    partial: failed.length > 0,
    allFailed,
    errors: failed,
    updatedAt: allFailed ? lastRefreshMeta.updatedAt : Date.now(),
  };

  return getNavigationWithStats();
}

// 获取导航列表并合并缓存统计（不落盘）
export function getNavigationWithStats() {
  const items = navigationModel.getAll();
  return items.map(item => {
    const stat = statsCache.get(item.id);
    return {
      ...item,
      seedCount: stat?.seedCount ?? 0,
      greenCount: stat?.greenCount ?? 0,
      redCount: stat?.redCount ?? 0,
      seedSize: stat?.seedSize ?? 0,
      seedingTime: stat?.seedingTime ?? 0,
      totalUploaded: stat?.totalUploaded ?? 0,
    };
  });
}