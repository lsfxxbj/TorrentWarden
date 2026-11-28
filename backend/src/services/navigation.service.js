import instanceModel from '../models/instance.model.js';
import clientFactory from './client.factory.js';
import navigationModel from '../models/navigation.model.js';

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

// 检查导航项是否匹配某个种子的 tracker 主机
function isMatch(navItem, trackerHost) {
  if (!trackerHost) return false;

  if (Array.isArray(navItem.domains)) {
    for (const domain of navItem.domains) {
      const domainHost = extractHost(domain);
      if (!domainHost) continue;
      if (trackerHost.replace(/^www\./, '') === String(domainHost).replace(/^www\./, '')) {
        return true;
      }
    }
  }

  if (Array.isArray(navItem.trackers)) {
    for (const tracker of navItem.trackers) {
      const navTrackerHost = extractHost(tracker);
      if (navTrackerHost && navTrackerHost.replace(/^www\./, '') === trackerHost.replace(/^www\./, '')) {
        return true;
      }
    }
  }

  return false;
}

// 计算并刷新统计数据，返回合并后的导航列表（不写入文件）
// 并发调用合并为一次，避免重复把所有实例的种子全量拉一遍。
let statsRefreshPromise = null;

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
  for (const item of navigationItems) {
    newStats.set(item.id, {
      seedCount: 0,
      seedSize: 0,
      seedingTime: 0,
      totalUploaded: 0,
    });
  }

  for (const inst of instances) {
    try {
      const client = clientFactory.getClient(inst);
      const torrents = await client.getTorrents();

      for (const torrent of torrents) {
        const trackerHost = extractHost(torrent.tracker);
        if (!trackerHost) continue;

        for (const item of navigationItems) {
          if (isMatch(item, trackerHost)) {
            const stat = newStats.get(item.id);
            stat.seedCount += 1;
            stat.seedSize += torrent.size || 0;
            stat.seedingTime += torrent.seedingTime || 0;
            stat.totalUploaded += torrent.uploaded || 0;
          }
        }
      }
    } catch (e) {
      console.warn(`刷新导航统计失败，实例 ${inst.name}: ${e.message}`);
    }
  }

  // 更新内存缓存，并移除已不存在的导航项条目
  statsCache.clear();
  for (const [id, stat] of newStats.entries()) {
    statsCache.set(id, {
      ...stat,
      updatedAt: Date.now(),
    });
  }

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
      seedSize: stat?.seedSize ?? 0,
      seedingTime: stat?.seedingTime ?? 0,
      totalUploaded: stat?.totalUploaded ?? 0,
    };
  });
}