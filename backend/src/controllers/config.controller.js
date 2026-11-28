import { getConfig, updateConfig } from '../utils/config.js';
import { aggregateService } from '../services/aggregate.service.js';
import asyncHandler from '../utils/asyncHandler.js';

export const getAppConfig = asyncHandler(async (req, res) => {
  res.json(getConfig());
});

export const updateAppConfig = asyncHandler(async (req, res) => {
  const newConfig = req.body;
  if (!newConfig || typeof newConfig !== 'object') {
    const err = new Error('请求体格式错误');
    err.status = 400;
    throw err;
  }
  // 只允许更新 cache.ttl 部分（高级设置）
  const allowedKeys = ['fullTorrents', 'summaryInstances', 'summaryTracker', 'crossSeed'];
  if (newConfig.cache && newConfig.cache.ttl) {
    const ttlPatch = newConfig.cache.ttl;
    const sanitized = {};
    for (const key of allowedKeys) {
      if (ttlPatch[key] === undefined) continue;
      const val = Number(ttlPatch[key]);
      // 有限性检查 + 1000ms 下限：TTL 过小会让缓存几乎立刻失效，
      // 等于把每个请求放大成对所有下载器的全量拉取（也是未授权配置接口的放大器）
      if (!Number.isFinite(val) || val < 1000 || val > 86400000) {
        const err = new Error(`${key} 必须是 1000 ~ 86400000 之间的数字`);
        err.status = 400;
        throw err;
      }
      sanitized[key] = val;
    }
    updateConfig({ cache: { ttl: sanitized } });
  } else {
    const err = new Error('仅支持更新 cache.ttl 配置');
    err.status = 400;
    throw err;
  }
  // 配置变更后清除所有后端缓存，使新 TTL 立即生效
  aggregateService.invalidateAllCache();
  res.json(getConfig());
});