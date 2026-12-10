import { Router } from 'express';
import { getPhotographyDepositPercentage } from '../controllers/settings.controller.js';

const router = Router();

// Expose only this explicitly public setting, never the full settings collection.
router.get('/photography-deposit-percentage', getPhotographyDepositPercentage);

export default router;
