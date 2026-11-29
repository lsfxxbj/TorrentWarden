import { Router } from 'express';
import {
  getNavigation,
  createNavigation,
  importNavigation,
  updateNavigation,
  deleteNavigation,
  refreshStats,
} from '../controllers/navigation.controller.js';

const router = Router();

router.get('/', getNavigation);
router.post('/', createNavigation);
router.post('/import', importNavigation);
router.put('/:id', updateNavigation);
router.delete('/:id', deleteNavigation);
router.post('/refresh-stats', refreshStats);

export default router;