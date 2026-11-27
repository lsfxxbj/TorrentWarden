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
      // Number('Infinity') 有限性检查，避免把 TTL 写成永不过期；非法值明确报错而非静默丢弃
      if (!Number.isFinite(val) || val <= 0 || val > 86400000) {
        const err = new Error(`${key} 必须是 1 ~ 86400000 之间的数字`);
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