import type { NextFunction, Response } from 'express';
import type { MaybeAuthenticatedRequest } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import { bookingRefundRequestSchema } from '../validators/bookkeeping.validator.js';
import { sharedServiceTypeParamSchema } from '../validators/shared-service.validator.js';
import { createCustomerBookingRefundRequest, listCustomerBookingRefundRequests } from '../services/booking-refund.service.js';

function customerId(req: MaybeAuthenticatedRequest): string {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user.id;
}

function sharedType(req: MaybeAuthenticatedRequest) {
  const parsed = sharedServiceTypeParamSchema.safeParse({ type: req.params['type'] });
  if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid service booking type');
  return parsed.data.type;
}

export async function createStudioRefundRequest(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = bookingRefundRequestSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid refund request');
    const result = await createCustomerBookingRefundRequest('studio', req.params['id'] as string, customerId(req), parsed.data.reason);
    sendSuccess(res, 'Photography refund request submitted', result, 201);
  } catch (error) { next(error); }
}

export async function listStudioRefundRequests(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await listCustomerBookingRefundRequests('studio', req.params['id'] as string, customerId(req));
    sendSuccess(res, 'Photography refund requests retrieved', result);
  } catch (error) { next(error); }
}

export async function createSharedServiceRefundRequest(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = bookingRefundRequestSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid refund request');
    const type = sharedType(req);
    const result = await createCustomerBookingRefundRequest('shared_service', req.params['id'] as string,
      customerId(req), parsed.data.reason, type);
    sendSuccess(res, 'Service refund request submitted', result, 201);
  } catch (error) { next(error); }
}

export async function listSharedServiceRefundRequests(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const type = sharedType(req);
    const result = await listCustomerBookingRefundRequests('shared_service', req.params['id'] as string, customerId(req), type);
    sendSuccess(res, 'Service refund requests retrieved', result);
  } catch (error) { next(error); }
}
