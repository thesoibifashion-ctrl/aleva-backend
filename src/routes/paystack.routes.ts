import { Router } from 'express';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';
import {
  preparePayment,
  initializePayment,
  verifyPayment,
  paystackWebhook,
  initializeStudioPayment,
  verifyStudioPayment,
} from '../controllers/paystack.controller.js';
import { verifyMySharedPaystack } from '../controllers/shared-service-booking.controller.js';

const router = Router();

// Webhook must receive the raw body for signature verification.
// Express parses JSON globally in app.ts, so req.body is already the parsed
// object — we re-stringify it in the controller for the HMAC check.
router.post('/webhook', paystackWebhook);

// Prepare a hidden pending order without submitting or clearing the cart.
router.post('/prepare', optionalAuth, preparePayment);

// Initialize: optionalAuth so both authenticated customers and guests can pay.
router.post('/initialize', optionalAuth, initializePayment);
router.post('/studio/bookings/:id/initialize', requireAuth, requireRole('customer', 'admin', 'super_admin'), initializeStudioPayment);

// Verify: public — frontend calls this after Paystack redirects back.
router.get('/verify/:reference', verifyPayment);
router.get('/studio/verify/:reference', verifyStudioPayment);
router.get('/service-bookings/verify/:reference', verifyMySharedPaystack);

export default router;
