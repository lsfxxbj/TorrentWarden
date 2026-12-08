import asyncHandler from '../utils/asyncHandler.js';
import { aggregateService } from '../services/aggregate.service.js';

/**
 * 聚合增量接口：返回所有实例的变化哈希和删除哈希
 */
export const getAllIncremental = asyncHandler(async (req, res) => {
  const result = await aggregateService.getAllIncremental();
  res.json(result);
});

/**
 * 批量获取完整种子信息
 */
export const getByHashes = asyncHandler(async (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('请求体格式错误，缺少 items 数组');
    err.status = 400;
    throw err;
  }
  const MAX_ITEMS = 50;
  const MAX_HASHES_PER_ITEM = 2000;
  if (items.length > MAX_ITEMS) {
    const err = new Error(`单次最多查询 ${MAX_ITEMS} 个实例`);
    err.status = 400;
    throw err;
  }
  for (const item of items) {
    if (!item.instanceId || !Array.isArray(item.hashes)) {
      const err = new Error('items 中每项必须包含 instanceId 和 hashes 数组');
      err.status = 400;
      throw err;
    }
    if (item.hashes.length > MAX_HASHES_PER_ITEM) {
      const err = new Error(`单个实例最多查询 ${MAX_HASHES_PER_ITEM} 个哈希`);
      err.status = 400;
      throw err;
    }
  }
  // 返回 { torrents, errors }：单实例故障不再让整个接口 500
  const result = await aggregateService.getByHashes(items);
  res.json(result);
});

/**
 * 仪表盘聚合统计（使用聚合服务优化版本）
 */
export const getSummary = asyncHandler(async (req, res) => {
  const summary = await aggregateService.getSummary();
  res.json(summary);
});

/**
 * 辅种聚合分页接口（使用聚合服务优化版本）
 */
export const getCrossSeed = asyncHandler(async (req, res) => {
  const {
    page = 1,
    size = 50,
    search = '',
    onlyMulti = false,
  } = req.query;

  const pageNum = Math.max(1, parseInt(page) || 1);
  const sizeNum = Math.min(200, Math.max(1, parseInt(size) || 50));
  const searchStr = String(search).trim();
  const onlyMultiBool = onlyMulti === 'true' || onlyMulti === true;

  const result = await aggregateService.getCrossSeed({
    page: pageNum,
    size: sizeNum,
    search: searchStr,
    onlyMulti: onlyMultiBool,
  });
  res.json(result);
});