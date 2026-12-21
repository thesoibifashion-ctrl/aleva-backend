import {
  createDirectStudioBooking, createStudioBookingDraft, decideStudioBookingPayment,
  findStudioBookingDraft, findSubmittedStudioBooking,
  findSubmittedStudioBookingAdmin, listCustomerSubmittedStudioBookings,
  listStudioBookingDrafts, listSubmittedStudioBookingsAdmin, submitStudioBookingDraft,
  submitStudioBookingPaymentProof, updateStudioBookingDraft, updateSubmittedStudioBooking,
  updateSubmittedStudioBookingStatus,
} from '../repositories/studio-booking.repository.js';
import { AppError } from '../utils/AppError.js';
import type {
  AdminStudioBookingFilters, CreateDirectStudioBookingInput, StudioBookingPaymentDecisionInput,
  SubmittedStudioBookingStatus, SubmitStudioBookingPaymentProofInput, UpdateStudioBookingDraftInput,
  UpdateSubmittedStudioBookingInput,
} from '../types/studio-booking.types.js';

function handleBookingError(error: unknown): never {
  const code = (error as { code?: string } | null)?.code;
  if (code === '23503') throw AppError.badRequest('A selected service, date, slot or inspiration does not exist');
  if (code === '23505') throw AppError.conflict('This time slot has already been booked');
  if (code === '40P01' || code === '40001') throw AppError.conflict('Booking availability changed during submission; please retry');
  if (code === '22P02') throw AppError.notFound('Studio booking not found');
  throw error;
}
export const createMyStudioBookingDraft = (customerId: string) => createStudioBookingDraft(customerId);
export async function createMyDirectStudioBooking(customerId: string, input: CreateDirectStudioBookingInput) {
  try { return await createDirectStudioBooking(customerId, input); }
  catch (error) { return handleBookingError(error); }
}
export const listMyStudioBookingDrafts = (customerId: string) => listStudioBookingDrafts(customerId);
export const listMySubmittedStudioBookings = (customerId: string) => listCustomerSubmittedStudioBookings(customerId);
export async function getMyStudioBookingDraft(customerId: string, id: string) {
  try {
    const booking = await findStudioBookingDraft(id, customerId);
    if (!booking) throw AppError.notFound('Studio booking draft not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
export async function updateMyStudioBookingDraft(customerId: string, id: string, input: UpdateStudioBookingDraftInput) {
  try {
    const booking = await updateStudioBookingDraft(id, customerId, input);
    if (!booking) throw AppError.notFound('Studio booking draft not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
export async function submitMyStudioBookingDraft(customerId: string, id: string) {
  try {
    const booking = await submitStudioBookingDraft(id, customerId);
    if (!booking) throw AppError.notFound('Studio booking draft not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
export async function submitMyStudioBookingPaymentProof(customerId: string, id: string, input: SubmitStudioBookingPaymentProofInput) {
  try {
    const booking = await submitStudioBookingPaymentProof(id, customerId, input);
    if (!booking) throw AppError.notFound('Studio booking not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
export async function updateMySubmittedStudioBooking(customerId: string, id: string, input: UpdateSubmittedStudioBookingInput) {
  try {
    const booking = await updateSubmittedStudioBooking(id, customerId, input);
    if (!booking) throw AppError.notFound('Studio booking not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
export async function getMySubmittedStudioBooking(customerId: string, id: string) {
  try {
    const booking = await findSubmittedStudioBooking(id, customerId);
    if (!booking) throw AppError.notFound('Studio booking not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
export const listAllSubmittedStudioBookings = (filters: AdminStudioBookingFilters) => listSubmittedStudioBookingsAdmin(filters);
export async function getSubmittedStudioBookingAdmin(id: string, includeTest = false) {
  try {
    const booking = await findSubmittedStudioBookingAdmin(id, undefined, includeTest);
    if (!booking) throw AppError.notFound('Studio booking not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
export async function setSubmittedStudioBookingStatus(id: string, status: SubmittedStudioBookingStatus) {
  try {
    const booking = await updateSubmittedStudioBookingStatus(id, status);
    if (!booking) throw AppError.notFound('Studio booking not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
export async function reviewStudioBookingPayment(id: string, reviewerId: string, input: StudioBookingPaymentDecisionInput) {
  try {
    const booking = await decideStudioBookingPayment(id, reviewerId, input, input.paymentId);
    if (!booking) throw AppError.notFound('Studio booking not found');
    return booking;
  } catch (error) { return handleBookingError(error); }
}
