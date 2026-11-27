import { Router } from 'express';
import {
  getNavigation,
  createNavigation,
  updateNavigation,
  deleteNavigation,
  refreshStats,
} from '../controllers/navigation.controller.js';

const router = Router();

router.get('/', getNavigation);
router.post('/', createNavigation);
router.put('/:id', updateNavigation);
router.delete('/:id', deleteNavigation);
router.post('/refresh-stats', refreshStats);

export default router;