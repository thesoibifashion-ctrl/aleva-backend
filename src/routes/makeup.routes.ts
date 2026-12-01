import { Router } from 'express';
import { getPublicMakeupItem, listPublicMakeup } from '../controllers/makeup.controller.js';

const router = Router();
router.get('/', listPublicMakeup);
router.get('/:slug', getPublicMakeupItem);
export default router;
