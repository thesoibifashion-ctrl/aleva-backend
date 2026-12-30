import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createAdminStudioInspiration, createAdminStudioMood, createAdminStudioService,
  getAdminStudioService, listAdminStudioInspirations, listAdminStudioMoods, listAdminStudioServices,
  updateAdminStudioInspiration, updateAdminStudioMood, updateAdminStudioService,
} from '../controllers/studio.controller.js';
import adminAvailabilityRoutes from './admin-studio-availability.routes.js';
import {
  getAdminStudioBooking, listAdminStudioBookings, reviewAdminStudioBookingPayment,
  updateAdminStudioBookingStatus,
} from '../controllers/studio-booking.controller.js';
import adminStudioGalleryRoutes from './admin-studio-gallery.routes.js';
import adminStudioAssignmentRoutes from './admin-studio-assignment.routes.js';
import {
  beginStudioCalendarAuthorization, completeStudioCalendarAuthorizationCallback,
  getStudioCalendarStatus, listFailedStudioDeliveries, retryStudioCalendarDelivery, retryStudioNotificationDelivery,
} from '../controllers/studio-integrations.controller.js';
import {
  createAdminAddon, createAdminOption, createAdminPackage, deleteAdminAddon, deleteAdminOption,
  deleteAdminPackage, getAdminOption, getAdminPackage, listAdminAddons, listAdminOptions, updateAdminAddon,
  updateAdminOption, updateAdminPackage,
} from '../controllers/studio-pricing.controller.js';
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
router.post('/service-bookings/:type/:id/calendar/retry', retryStudioCalendarDelivery);
router.get('/services', listAdminStudioServices);
router.get('/services/:id', getAdminStudioService);
router.post('/services', createAdminStudioService);
router.patch('/services/:id', updateAdminStudioService);
router.get('/services/:serviceId/pricing-options', listAdminOptions);
router.post('/services/:serviceId/pricing-options', createAdminOption);
router.get('/pricing-options/:id', getAdminOption);
router.patch('/pricing-options/:id', updateAdminOption);
router.delete('/pricing-options/:id', deleteAdminOption);
router.post('/pricing-options/:optionId/packages', createAdminPackage);
router.get('/pricing-packages/:id', getAdminPackage);
router.patch('/pricing-packages/:id', updateAdminPackage);
router.delete('/pricing-packages/:id', deleteAdminPackage);
router.get('/services/:serviceId/pricing-addons', listAdminAddons);
router.post('/services/:serviceId/pricing-addons', createAdminAddon);
router.patch('/pricing-addons/:id', updateAdminAddon);
router.delete('/pricing-addons/:id', deleteAdminAddon);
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
router.use('/', adminStudioAssignmentRoutes);
router.use('/', adminAvailabilityRoutes);
export default router;
