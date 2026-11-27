import { Router } from 'express';
import {
  getInstances,
  createInstance,
  updateInstance,
  deleteInstance,
  setDefaultInstance,
  testInstance,
} from '../controllers/instance.controller.js';

const router = Router();

router.get('/', getInstances);
router.post('/', createInstance);
router.put('/:id', updateInstance);
router.delete('/:id', deleteInstance);
router.post('/:id/set-default', setDefaultInstance);
router.post('/test', testInstance);

export default router;