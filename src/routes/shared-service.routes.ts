import { Router } from 'express';
import { getPublicService, listPublicServices } from '../controllers/shared-service.controller.js';
import { listPublicSharedAvailability } from '../controllers/shared-service-availability.controller.js';

const router = Router();
router.get('/:type', listPublicServices);
router.get('/:type/:serviceId/availability', listPublicSharedAvailability);
router.get('/:type/:slug', getPublicService);
export default router;
