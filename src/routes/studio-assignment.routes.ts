import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { myAssignments, setAssignmentStatus } from '../controllers/studio-assignment.controller.js';
const router=Router();
router.use(requireAuth,requireRole('staff','admin','super_admin'));
router.get('/mine',myAssignments);
router.patch('/:assignmentId/status',setAssignmentStatus);
export default router;
