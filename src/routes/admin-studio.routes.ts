import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createAdminStudioInspiration, createAdminStudioMood, createAdminStudioService,
  listAdminStudioInspirations, listAdminStudioMoods, listAdminStudioServices,
  updateAdminStudioInspiration, updateAdminStudioMood, updateAdminStudioService,
} from '../controllers/studio.controller.js';
import adminAvailabilityRoutes from './admin-studio-availability.routes.js';
import {
  getAdminStudioBooking, listAdminStudioBookings, reviewAdminStudioBookingPayment,
  updateAdminStudioBookingStatus,
} from '../controllers/studio-booking.controller.js';
import adminStudioGalleryRoutes from './admin-studio-gallery.routes.js';
import {
  beginStudioCalendarAuthorization, completeStudioCalendarAuthorizationCallback,
  getStudioCalendarStatus, listFailedStudioDeliveries, retryStudioCalendarDelivery, retryStudioNotificationDelivery,
} from '../controllers/studio-integrations.controller.js';
const router = Router();
// This callback is intentionally public; one-time server-side OAuth state binds it to the
// admin-initiated flow without requiring a personal Google or app sign-in.
router.get('/calendar/oauth/callback', completeStudioCalendarAuthorizationCallback);
router.use(requireAuth);
router.use(requireRole('admin', 'super_admin'));
router.get('/calendar/oauth/start', beginStudioCalendarAuthorization);
router.get('/calendar/oauth/status', getStudioCalendarStatus);
router.get('/integrations/failed', listFailedStudioDeliveries);
router.post('/notifications/:id/retry', retryStudioNotificationDelivery);
router.post('/bookings/:id/calendar/retry', retryStudioCalendarDelivery);
router.get('/services', listAdminStudioServices);
router.post('/services', createAdminStudioService);
router.patch('/services/:id', updateAdminStudioService);
router.get('/moods', listAdminStudioMoods);
router.post('/moods', createAdminStudioMood);
router.patch('/moods/:id', updateAdminStudioMood);
router.get('/inspirations', listAdminStudioInspirations);
router.post('/inspirations', createAdminStudioInspiration);
router.patch('/inspirations/:id', updateAdminStudioInspiration);
router.get('/bookings', listAdminStudioBookings);
router.get('/bookings/:id', getAdminStudioBooking);
router.patch('/bookings/:id/status', updateAdminStudioBookingStatus);
router.patch('/bookings/:id/payment', reviewAdminStudioBookingPayment);
router.patch('/bookings/:id/payments/:paymentId', reviewAdminStudioBookingPayment);
router.use('/', adminStudioGalleryRoutes);
router.use('/', adminAvailabilityRoutes);
export default router;
