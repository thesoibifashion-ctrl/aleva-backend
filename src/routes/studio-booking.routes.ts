import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createBookingDraft, createDirectBooking, getBooking, getBookingDraft, listBookingDrafts, listMyBookings,
  submitBookingDraft, submitBookingPaymentProof, updateBookingDraft,
} from '../controllers/studio-booking.controller.js';
const router = Router();
router.use(requireAuth);
router.use(requireRole('customer'));
router.get('/drafts', listBookingDrafts);
router.get('/', listMyBookings);
router.post('/drafts', createBookingDraft);
router.post('/', createDirectBooking);
router.get('/drafts/:id', getBookingDraft);
router.patch('/drafts/:id', updateBookingDraft);
router.post('/drafts/:id/submit', submitBookingDraft);
router.patch('/:id/payment-proof', submitBookingPaymentProof);
router.get('/:id', getBooking);
export default router;
