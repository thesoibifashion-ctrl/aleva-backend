import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getMyStudioGalleryDetails, listMyStudioGalleries, replaceMyStudioGalleryPhotoSelections,
  submitMyStudioGalleryPhotoSelections, getMyStudioGalleryDraftSelection,
} from '../controllers/studio-customer-gallery.controller.js';
const router = Router();
router.use(requireAuth);
router.use(requireRole('customer'));
router.get('/', listMyStudioGalleries);
router.get('/:id/selections/draft', getMyStudioGalleryDraftSelection);
router.get('/:id', getMyStudioGalleryDetails);
router.put('/:id/selections', replaceMyStudioGalleryPhotoSelections);
router.post('/:id/selections/submit', submitMyStudioGalleryPhotoSelections);
export default router;
