import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getAdminSharedBooking, listAdminSharedBookings, reviewAdminSharedPayment,
  updateAdminSharedBookingStatus,
} from '../controllers/shared-service-booking.controller.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'super_admin'));
router.get('/:type', listAdminSharedBookings);
router.get('/:type/:id', getAdminSharedBooking);
router.patch('/:type/:id/status', updateAdminSharedBookingStatus);
router.patch('/:type/:id/payments/:paymentId', reviewAdminSharedPayment);
export default router;
