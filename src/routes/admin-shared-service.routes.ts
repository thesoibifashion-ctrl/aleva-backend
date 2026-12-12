import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createAdminService, createAdminServiceAddon, deactivateAdminService, deleteAdminServiceAddon,
  getAdminService, listAdminServiceAddons, listAdminServices, updateAdminService, updateAdminServiceAddon,
} from '../controllers/shared-service.controller.js';
import {
  bulkCreateAdminSharedAvailabilityDates, createAdminSharedAvailabilityDate,
  createAdminSharedAvailabilitySlot, deleteAdminSharedAvailabilityDate,
  deleteAdminSharedAvailabilitySlot, listAdminSharedAvailability,
  updateAdminSharedAvailabilityDate, updateAdminSharedAvailabilitySlot,
} from '../controllers/shared-service-availability.controller.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'super_admin'));
router.get('/:type', listAdminServices);
router.post('/:type', createAdminService);
router.get('/:type/:id', getAdminService);
router.patch('/:type/:id', updateAdminService);
router.delete('/:type/:id', deactivateAdminService);
router.get('/:type/:serviceId/addons', listAdminServiceAddons);
router.post('/:type/:serviceId/addons', createAdminServiceAddon);
router.patch('/:type/:serviceId/addons/:addonId', updateAdminServiceAddon);
router.delete('/:type/:serviceId/addons/:addonId', deleteAdminServiceAddon);
router.get('/:type/:serviceId/availability', listAdminSharedAvailability);
router.post('/:type/:serviceId/availability/dates', createAdminSharedAvailabilityDate);
router.post('/:type/:serviceId/availability/dates/bulk', bulkCreateAdminSharedAvailabilityDates);
router.patch('/:type/:serviceId/availability/dates/:dateId', updateAdminSharedAvailabilityDate);
router.delete('/:type/:serviceId/availability/dates/:dateId', deleteAdminSharedAvailabilityDate);
router.post('/:type/:serviceId/availability/dates/:dateId/slots', createAdminSharedAvailabilitySlot);
router.patch('/:type/:serviceId/availability/slots/:slotId', updateAdminSharedAvailabilitySlot);
router.delete('/:type/:serviceId/availability/slots/:slotId', deleteAdminSharedAvailabilitySlot);
export default router;
