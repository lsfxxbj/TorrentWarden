import { Router } from 'express';
import { getAppConfig, updateAppConfig } from '../controllers/config.controller.js';

const router = Router();

router.get('/', getAppConfig);
router.put('/', updateAppConfig);

export default router;