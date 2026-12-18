import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getAdditionalPhotoRate, getPhotographyDepositPercentage, listSettings, updateSetting,
} from '../controllers/settings.controller.js';
import { listAdminUsers, updateAdminUserRole } from '../controllers/user-management.controller.js';

const router = Router();

router.use(requireAuth);
router.use(requireRole('admin', 'super_admin'));

// User-role management is deliberately Super Admin-only, even though the
// surrounding settings namespace remains available to admins.
router.get('/users', requireRole('super_admin'), listAdminUsers);
router.patch('/users/:id/role', requireRole('super_admin'), updateAdminUserRole);

router.get('/', listSettings);
router.get('/photography-deposit-percentage', getPhotographyDepositPercentage);
router.get('/additional-photo-rate', getAdditionalPhotoRate);
router.patch('/:key', updateSetting);

export default router;
