import type { NextFunction, Request, Response } from 'express';
import type { MaybeAuthenticatedRequest } from '../types/api.types.js';
import type { SharedServiceBookingStatus, CreateSharedServiceBookingInput } from '../types/shared-service-booking.types.js';
import type { SharedServiceType } from '../types/shared-service.types.js';
import { HttpStatus } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import {
  createCustomerSharedServiceBooking, decideManagedSharedPayment, getCustomerSharedBooking,
  getManagedSharedBooking, listCustomerSharedBookings,
  listManagedSharedBookings, submitCustomerSharedTransfer, updateManagedSharedBookingStatus,
} from '../services/shared-service-booking.service.js';
import {
  createSharedServiceBookingSchemaForType, sharedServicePaymentDecisionSchema,
  sharedServicePaystackSchema, sharedServiceTransferSchema, sharedServiceTypeSchema,
} from '../validators/shared-service.validator.js';
import { sharedServiceBookingStatusSchema } from '../validators/shared-service-booking.validator.js';
import { initializeSharedServicePaystack, verifySharedServicePaystack } from '../services/shared-service-paystack.service.js';

function parse<T>(result: { success: boolean; data?: T; error?: { issues: Array<{ message: string }> } }): T {
  if (!result.success) throw AppError.badRequest(result.error?.issues[0]?.message ?? 'Invalid service booking request');
  return result.data as T;
}
function type(req: Request): SharedServiceType { return parse(sharedServiceTypeSchema.safeParse(req.params['type'])); }
function customer(req: MaybeAuthenticatedRequest): string {
  if (!req.user || req.user.role !== 'customer') throw AppError.unauthorized('Customer authentication required');
  return req.user.id;
}
export async function listMySharedBookings(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service bookings retrieved', await listCustomerSharedBookings(customer(req), type(req))); } catch (error) { next(error); }
}
export async function createMySharedBooking(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const serviceType = type(req);
    const result = createSharedServiceBookingSchemaForType(serviceType).safeParse(req.body);
    if (!result.success) throw AppError.badRequest(result.error.issues[0]?.message ?? 'Invalid service booking');
    const parsed = result.data;
    sendSuccess(res, 'Service booking created', await createCustomerSharedServiceBooking(
      serviceType, customer(req), parsed as CreateSharedServiceBookingInput,
    ), HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function getMySharedBooking(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service booking retrieved', await getCustomerSharedBooking(customer(req), type(req), req.params['id'] as string)); } catch (error) { next(error); }
}
export async function submitMySharedTransfer(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = parse(sharedServiceTransferSchema.safeParse(req.body));
    sendSuccess(res, 'Service bank-transfer payment submitted for review', await submitCustomerSharedTransfer(
      type(req), req.params['id'] as string, customer(req), parsed,
    ));
  } catch (error) { next(error); }
}
export async function initializeMySharedPaystack(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = parse(sharedServicePaystackSchema.safeParse(req.body));
    sendSuccess(res, 'Service Paystack payment initialized', await initializeSharedServicePaystack(
      type(req), req.params['id'] as string, customer(req), parsed.amount,
    ));
  } catch (error) { next(error); }
}
export async function verifyMySharedPaystack(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service Paystack payment verified', await verifySharedServicePaystack(req.params['reference'] as string)); }
  catch (error) { next(error); }
}
export async function listAdminSharedBookings(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service bookings retrieved', await listManagedSharedBookings(type(req))); } catch (error) { next(error); }
}
export async function getAdminSharedBooking(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service booking retrieved', await getManagedSharedBooking(type(req), req.params['id'] as string)); } catch (error) { next(error); }
}
export async function reviewAdminSharedPayment(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = parse(sharedServicePaymentDecisionSchema.safeParse(req.body));
    if (!req.user) throw AppError.unauthorized('Admin authentication required');
    sendSuccess(res, 'Service payment reviewed', await decideManagedSharedPayment(
      type(req), req.params['id'] as string, req.params['paymentId'] as string, req.user.id, parsed,
    ));
  } catch (error) { next(error); }
}
export async function updateAdminSharedBookingStatus(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = parse(sharedServiceBookingStatusSchema.safeParse(req.body));
    sendSuccess(res, 'Service booking status updated', await updateManagedSharedBookingStatus(
      type(req), req.params['id'] as string, parsed.status as SharedServiceBookingStatus,
    ));
  } catch (error) { next(error); }
}
