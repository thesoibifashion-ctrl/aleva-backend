import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createMySharedBooking, getMySharedBooking, initializeMySharedPaystack, listMySharedBookings, submitMySharedTransfer,
  updateMySharedBooking,
} from '../controllers/shared-service-booking.controller.js';

const router = Router();
router.use(requireAuth, requireRole('customer'));
router.get('/:type', listMySharedBookings);
router.post('/:type', createMySharedBooking);
router.get('/:type/:id', getMySharedBooking);
router.patch('/:type/:id', updateMySharedBooking);
router.post('/:type/:id/payments/bank-transfer', submitMySharedTransfer);
router.post('/:type/:id/payments/paystack', initializeMySharedPaystack);
export default router;
