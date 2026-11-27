import navigationModel from '../models/navigation.model.js';
import asyncHandler from '../utils/asyncHandler.js';
import { refreshNavigationStats, getNavigationWithStats } from '../services/navigation.service.js';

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

export const deleteNavigation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const success = await navigationModel.delete(id);
  if (!success) {
    throw Object.assign(new Error('导航项不存在'), { status: 404 });
  }
  res.json({ ok: true });
});

// 刷新导航统计（返回合并后的完整列表）
export const refreshStats = asyncHandler(async (req, res) => {
  const items = await refreshNavigationStats();
  res.json(items);
});