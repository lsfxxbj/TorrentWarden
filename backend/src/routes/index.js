import { Router } from 'express';
import instanceRoutes from './instance.routes.js';
import torrentRoutes from './torrent.routes.js';
import configRoutes from './config.routes.js';
import navigationRoutes from './navigation.routes.js';
import { getAllTorrents } from '../controllers/torrent.controller.js';
import {
  getAllIncremental,
  getByHashes,
  getSummary,
  getCrossSeed,
} from '../controllers/aggregate.controller.js';

const router = Router();

// 实例 CRUD 路由
router.use('/instances', instanceRoutes);

// 实例相关任务路由
router.use('/instances', torrentRoutes);

// 聚合任务路由
router.get('/torrents/all', getAllTorrents);
router.get('/torrents/all/incremental', getAllIncremental);
router.post('/torrents/all/by-hashes', getByHashes);
router.get('/aggregate/summary', getSummary);
router.get('/aggregate/cross-seed', getCrossSeed);

// 配置路由
router.use('/config', configRoutes);

// 导航路由
router.use('/navigation', navigationRoutes);

export default router;