import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getPhotographyDepositPercentage, listSettings, updateSetting } from '../controllers/settings.controller.js';

const router = Router();

router.use(requireAuth);
router.use(requireRole('admin', 'super_admin'));

router.get('/', listSettings);
router.get('/photography-deposit-percentage', getPhotographyDepositPercentage);
router.patch('/:key', updateSetting);

export default router;
