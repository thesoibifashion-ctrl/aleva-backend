import { Router } from 'express';
import { applyRewardCredit } from '../controllers/referral-rewards.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createSharedServiceRefundRequest, listSharedServiceRefundRequests } from '../controllers/booking-refund.controller.js';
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
router.post('/:type/:id/payments/rewards', applyRewardCredit);
router.get('/:type/:id/refunds', listSharedServiceRefundRequests);
router.post('/:type/:id/refunds', createSharedServiceRefundRequest);
export default router;
