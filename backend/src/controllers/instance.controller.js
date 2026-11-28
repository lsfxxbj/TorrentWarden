import instanceService from '../services/instance.service.js';
import asyncHandler from '../utils/asyncHandler.js';

export const getInstances = asyncHandler(async (req, res) => {
  // ?refresh=1：用户主动刷新实例状态，跳过 60s 版本缓存立即重新探测
  const force = req.query.refresh === '1' || req.query.refresh === 'true';
  const instances = await instanceService.getInstancesWithVersion(force);
  res.json(instances);
});

export const createInstance = asyncHandler(async (req, res) => {
  const instance = await instanceService.createInstance(req.body);
  res.status(201).json(instance);
});

export const updateInstance = asyncHandler(async (req, res) => {
  const updated = await instanceService.updateInstance(req.params.id, req.body);
  res.json(updated);
});

export const deleteInstance = asyncHandler(async (req, res) => {
  await instanceService.deleteInstance(req.params.id);
  res.json({ ok: true });
});

export const setDefaultInstance = asyncHandler(async (req, res) => {
  const updated = await instanceService.setDefaultInstance(req.params.id);
  res.json(updated);
});

export const testInstance = asyncHandler(async (req, res) => {
  const result = await instanceService.testConnection(req.body);
  res.json(result);
});