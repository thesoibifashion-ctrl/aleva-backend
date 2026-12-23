import type { NextFunction, Response } from 'express';
import { z } from 'zod';
import type { MaybeAuthenticatedRequest } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import { customerReferralData, getRewardSettings, listAdminReferrals, listAdminRewards, referralOverview, redeemRewardCredit, revokeReferralReward, updateRewardSettings } from '../services/referral-rewards.service.js';

export async function getMyReferrals(req: MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{if(!req.user)throw AppError.unauthorized('Authentication required');sendSuccess(res,'Referral overview retrieved',{...(await referralOverview(req.user.id)),...(await customerReferralData(req.user.id))})}catch(e){next(e)}}
export async function getReferralSettings(_req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{sendSuccess(res,'Referral settings retrieved',await getRewardSettings())}catch(e){next(e)}}
export async function patchReferralSettings(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{
  const schema=z.object({attributionEnabled:z.boolean(),attributionDurationDays:z.number().int().positive().nullable(),rewardType:z.enum(['percentage','fixed']),rewardValue:z.number().positive().max(100000000),rewardExpiryDays:z.number().int().positive().nullable()}).strict();
  const parsed=schema.safeParse(req.body);if(!parsed.success)throw AppError.badRequest(parsed.error.issues[0]?.message??'Invalid referral settings');if(!req.user)throw AppError.unauthorized('Authentication required');
  sendSuccess(res,'Referral settings updated',await updateRewardSettings(parsed.data,req.user.id));
}catch(e){next(e)}}
export async function getAdminReferrals(_req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{sendSuccess(res,'Referral records retrieved',await listAdminReferrals())}catch(e){next(e)}}
export async function getAdminRewards(_req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{sendSuccess(res,'Referral rewards retrieved',await listAdminRewards())}catch(e){next(e)}}
export async function revokeReward(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{
  const parsed=z.object({reason:z.string().trim().min(1).max(2000)}).strict().safeParse(req.body);if(!parsed.success)throw AppError.badRequest(parsed.error.issues[0]?.message??'A revocation reason is required');if(!req.user)throw AppError.unauthorized('Authentication required');
  await revokeReferralReward(req.params['id'] as string,req.user.id,parsed.data.reason);sendSuccess(res,'Referral reward revoked');
}catch(e){next(e)}}
export async function applyRewardCredit(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{
 const parsed=z.object({amount:z.number().positive().multipleOf(0.01).optional(),operationId:z.string().uuid().optional()}).strict().safeParse(req.body??{});if(!parsed.success)throw AppError.badRequest(parsed.error.issues[0]?.message??'Invalid reward payment');if(!req.user)throw AppError.unauthorized('Authentication required');
 const routeType=String(req.params['type']??'studio');
 const bookingType=routeType==='studio'?'studio':(['makeup','videography','rentals'].includes(routeType)?'shared_service':null);
 if(!bookingType)throw AppError.badRequest('Invalid booking type');
 const key=req.header('Idempotency-Key');if(key&&key.length>120)throw AppError.badRequest('Idempotency-Key is too long');
 sendSuccess(res,'Reward credit applied',await redeemRewardCredit(req.user.id,bookingType,req.params['id'] as string,parsed.data.amount,key,parsed.data.operationId,bookingType==='shared_service'?routeType as 'makeup'|'videography'|'rentals':undefined));
}catch(e){next(e)}}
