import { Router } from 'express';
import {
  blockAdminAvailabilityDate, listAdminStudioAvailability, updateAdminAvailabilityBlock,
} from '../controllers/studio-availability.controller.js';
const router = Router();
router.get('/availability', listAdminStudioAvailability);
router.post('/availability/dates', blockAdminAvailabilityDate);
router.patch('/availability/dates/:id', updateAdminAvailabilityBlock);
export default router;
