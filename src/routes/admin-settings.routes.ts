import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getAdditionalPhotoRate, getPhotographyDepositPercentage, getStudioHourlyCapacity, getStudioOperatingHours,
  listSettings, updateSetting, updateStudioHourlyCapacity, updateStudioOperatingHours,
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
router.get('/studio-operating-hours', getStudioOperatingHours);
router.patch('/studio-operating-hours', updateStudioOperatingHours);
router.get('/studio-hourly-capacity', getStudioHourlyCapacity);
router.patch('/studio-hourly-capacity', updateStudioHourlyCapacity);
router.patch('/:key', updateSetting);

export default router;
