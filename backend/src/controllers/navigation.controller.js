import navigationModel from '../models/navigation.model.js';
import asyncHandler from '../utils/asyncHandler.js';
import { refreshNavigationStats, getNavigationWithStats, getNavigationStatsMeta } from '../services/navigation.service.js';

export const getNavigation = asyncHandler(async (req, res) => {
  // 返回合并了缓存统计的列表
  res.json(getNavigationWithStats());
});

export const createNavigation = asyncHandler(async (req, res) => {
  const { name, nickname, domains, trackers, openDate, closeDate, online, owned, iconUrl } = req.body;

  if (!name || typeof name !== 'string' || name.trim() === '') {
    throw Object.assign(new Error('名称不能为空'), { status: 400 });
  }
  if (!Array.isArray(domains) || domains.length === 0 || domains.some(d => typeof d !== 'string' || d.trim() === '')) {
    throw Object.assign(new Error('至少提供一个有效域名'), { status: 400 });
  }
  if (trackers !== undefined && !Array.isArray(trackers)) {
    throw Object.assign(new Error('trackers 必须为数组'), { status: 400 });
  }

  const item = await navigationModel.create({
    name: name.trim(),
    nickname: nickname?.trim() || '',
    domains: domains.map(d => d.trim()),
    trackers: trackers || [],
    openDate: openDate?.trim() || '',
    closeDate: closeDate?.trim() || '',
    online: online !== undefined ? !!online : false,
    owned: owned !== undefined ? !!owned : false,
    iconUrl: iconUrl?.trim() || null,
  });

  res.status(201).json(item);
});

export const updateNavigation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = navigationModel.findById(id);
  if (!existing) {
    throw Object.assign(new Error('导航项不存在'), { status: 404 });
  }

  const { name, nickname, domains, trackers, openDate, closeDate, online, owned, iconUrl } = req.body;
  const patch = {};

  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim() === '') {
      throw Object.assign(new Error('名称不能为空'), { status: 400 });
    }
    patch.name = name.trim();
  }
  if (nickname !== undefined) patch.nickname = nickname.trim();
  if (domains !== undefined) {
    if (!Array.isArray(domains) || domains.length === 0 || domains.some(d => typeof d !== 'string' || d.trim() === '')) {
      throw Object.assign(new Error('至少提供一个有效域名'), { status: 400 });
    }
    patch.domains = domains.map(d => d.trim());
  }
  if (trackers !== undefined) {
    if (!Array.isArray(trackers)) {
      throw Object.assign(new Error('trackers 必须为数组'), { status: 400 });
    }
    patch.trackers = trackers;
  }
  if (openDate !== undefined) patch.openDate = openDate.trim();
  if (closeDate !== undefined) patch.closeDate = closeDate.trim();
  if (online !== undefined) patch.online = !!online;
  if (owned !== undefined) patch.owned = !!owned;
  if (iconUrl !== undefined) patch.iconUrl = iconUrl?.trim() || null;

  const updated = await navigationModel.update(id, patch);
  res.json(updated);
});

// 兼容纯数组配置、导出数据包装对象（config/items/data/navigation）以及原始 navigation.json
export function extractImportItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return null;
  for (const key of ['config', 'items', 'data', 'navigation']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return null;
}

export function validateImportItems(items) {
  if (!Array.isArray(items) || items.length === 0) return '导入内容必须是非空 JSON 数组或包含 config/items/data 的对象';
  for (const [index, item] of items.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return `第 ${index + 1} 项必须是对象`;
    if (typeof item.name !== 'string' || !item.name.trim()) return `第 ${index + 1} 项缺少名称`;
    for (const key of ['domains', 'trackers']) {
      if (item[key] !== undefined && (!Array.isArray(item[key]) || item[key].some(v => typeof v !== 'string'))) {
        return `第 ${index + 1} 项的 ${key} 必须是字符串数组`;
      }
    }
    for (const key of ['openDate', 'closeDate']) {
      if (item[key] !== undefined && typeof item[key] !== 'string') return `第 ${index + 1} 项的 ${key} 必须是字符串`;
    }
    for (const key of ['online', 'owned']) {
      if (item[key] !== undefined && typeof item[key] !== 'boolean') return `第 ${index + 1} 项的 ${key} 必须是布尔值`;
    }
  }
  return null;
}

export const importNavigation = asyncHandler(async (req, res) => {
  const items = extractImportItems(req.body);
  const error = validateImportItems(items);
  if (error) throw Object.assign(new Error(error), { status: 400 });
  res.json(await navigationModel.importItems(items));
});

export const deleteNavigation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const success = await navigationModel.delete(id);
  if (!success) {
    throw Object.assign(new Error('导航项不存在'), { status: 404 });
  }
  res.json({ ok: true });
});

// 刷新导航统计：返回合并后的完整列表 + 本次刷新的成功/失败标记，
// 让前端按结果提示，而不是无条件弹「统计已刷新」。
export const refreshStats = asyncHandler(async (req, res) => {
  const items = await refreshNavigationStats();
  res.json({ items, stats: getNavigationStatsMeta() });
});