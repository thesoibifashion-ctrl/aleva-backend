import { Router } from 'express';
import { requireAuth,requireRole } from '../middleware/auth.js';
import { getMyReferrals,getAdminReferrals,getAdminRewards,getReferralSettings,patchReferralSettings,revokeReward } from '../controllers/referral-rewards.controller.js';
const customer=Router();customer.use(requireAuth,requireRole('customer'));customer.get('/',getMyReferrals);
const admin=Router();admin.use(requireAuth,requireRole('admin','super_admin'));admin.get('/settings',getReferralSettings);admin.patch('/settings',patchReferralSettings);admin.get('/referrals',getAdminReferrals);admin.get('/rewards',getAdminRewards);admin.post('/rewards/:id/revoke',revokeReward);
export {customer as customerReferralRoutes,admin as adminReferralRoutes};
