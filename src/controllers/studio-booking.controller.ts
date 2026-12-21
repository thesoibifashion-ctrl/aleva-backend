import type { NextFunction, Response } from 'express';
import type { MaybeAuthenticatedRequest } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { HttpStatus } from '../types/api.types.js';
import { sendSuccess } from '../utils/response.js';
import {
  createMyDirectStudioBooking, createMyStudioBookingDraft, getMyStudioBookingDraft, getMySubmittedStudioBooking,
  getSubmittedStudioBookingAdmin, listAllSubmittedStudioBookings,
  listMyStudioBookingDrafts, listMySubmittedStudioBookings, setSubmittedStudioBookingStatus,
  reviewStudioBookingPayment, submitMyStudioBookingDraft, submitMyStudioBookingPaymentProof,
  updateMyStudioBookingDraft, updateMySubmittedStudioBooking,
} from '../services/studio-booking.service.js';
import { initializeStudioBookingPayment } from '../services/studio-paystack.service.js';
import {
  createDirectStudioBookingSchema, studioBookingPaymentDecisionSchema,
  submitStudioBookingPaymentProofSchema, updateStudioBookingDraftSchema,
  updateSubmittedStudioBookingSchema,
} from '../validators/studio-booking.validator.js';
import { adminStudioBookingQuerySchema, updateStudioBookingStatusSchema } from '../validators/studio-booking-admin.validator.js';

function customerId(req: MaybeAuthenticatedRequest): string {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user.id;
}
export async function createBookingDraft(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio booking draft created', await createMyStudioBookingDraft(customerId(req)), HttpStatus.CREATED); } catch (error) { next(error); }
}
export async function createDirectBooking(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createDirectStudioBookingSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid Studio booking');
    const id = customerId(req);
    const booking = await createMyDirectStudioBooking(id, parsed.data);
    if (parsed.data.paymentMethod === 'paystack') {
      const payment = await initializeStudioBookingPayment(booking.id, id, parsed.data.paymentAmount);
      const updatedBooking = await getMySubmittedStudioBooking(id, booking.id);
      sendSuccess(res, 'Studio booking submitted and Paystack payment initialized', {
        booking: updatedBooking,
        payment,
      }, HttpStatus.CREATED);
      return;
    }
    // Bank transfer follows the existing booking/proof workflow; paymentAmount is intentionally ignored.
    sendSuccess(res, 'Studio booking submitted for review', booking, HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function listBookingDrafts(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio booking drafts retrieved', await listMyStudioBookingDrafts(customerId(req))); } catch (error) { next(error); }
}
export async function listMyBookings(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio bookings retrieved', await listMySubmittedStudioBookings(customerId(req))); } catch (error) { next(error); }
}
export async function getBookingDraft(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio booking draft retrieved', await getMyStudioBookingDraft(customerId(req), req.params['id'] as string)); } catch (error) { next(error); }
}
export async function updateBookingDraft(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateStudioBookingDraftSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid booking draft update');
    sendSuccess(res, 'Studio booking draft updated', await updateMyStudioBookingDraft(customerId(req), req.params['id'] as string, parsed.data));
  } catch (error) { next(error); }
}
export async function submitBookingDraft(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio booking submitted for review', await submitMyStudioBookingDraft(customerId(req), req.params['id'] as string)); } catch (error) { next(error); }
}
export async function submitBookingPaymentProof(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = submitStudioBookingPaymentProofSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid payment proof');
    sendSuccess(res, 'Studio payment proof submitted for review', await submitMyStudioBookingPaymentProof(
      customerId(req), req.params['id'] as string, parsed.data,
    ));
  } catch (error) { next(error); }
}
export async function updateBooking(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateSubmittedStudioBookingSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid Studio booking update');
    sendSuccess(res, 'Studio booking updated', await updateMySubmittedStudioBooking(
      customerId(req), req.params['id'] as string, parsed.data,
    ));
  } catch (error) { next(error); }
}
export async function getBooking(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio booking retrieved', await getMySubmittedStudioBooking(customerId(req), req.params['id'] as string)); } catch (error) { next(error); }
}
export async function listAdminStudioBookings(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = adminStudioBookingQuerySchema.safeParse(req.query);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid booking filters');
    sendSuccess(res, 'Studio bookings retrieved', await listAllSubmittedStudioBookings(parsed.data));
  } catch (error) { next(error); }
}
export async function getAdminStudioBooking(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio booking retrieved', await getSubmittedStudioBookingAdmin(req.params['id'] as string, req.query['includeTest'] === 'true')); } catch (error) { next(error); }
}
export async function updateAdminStudioBookingStatus(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateStudioBookingStatusSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid booking status');
    sendSuccess(res, 'Studio booking status updated', await setSubmittedStudioBookingStatus(req.params['id'] as string, parsed.data.status));
  } catch (error) { next(error); }
}
export async function reviewAdminStudioBookingPayment(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = studioBookingPaymentDecisionSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid Studio payment decision');
    if (!req.user) throw AppError.unauthorized('Admin authentication required');
    sendSuccess(res, 'Studio payment reviewed', await reviewStudioBookingPayment(
      req.params['id'] as string, req.user.id,
      { ...parsed.data, paymentId: (req.params['paymentId'] as string | undefined) ?? parsed.data.paymentId },
    ));
  } catch (error) { next(error); }
}
