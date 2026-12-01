import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createAdminMakeup, deleteAdminMakeup, getAdminMakeup, listAdminMakeup, updateAdminMakeup,
} from '../controllers/makeup.controller.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'super_admin'));
router.get('/', listAdminMakeup);
router.get('/:id', getAdminMakeup);
router.post('/', createAdminMakeup);
router.patch('/:id', updateAdminMakeup);
router.delete('/:id', deleteAdminMakeup);
export default router;
