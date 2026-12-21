import {
  createSharedServiceBooking, createSharedServicePaystackPaymentAttempt, createSharedServiceTransferPayment,
  decideAdminSharedServicePayment, findAdminSharedServiceBooking, findCustomerSharedServiceBooking,
  listAdminSharedServiceBookings, listCustomerSharedServiceBookings, updateAdminSharedServiceBookingStatus,
  updateCustomerSharedServiceBooking as updateCustomerSharedServiceBookingRecord,
} from '../repositories/shared-service-booking.repository.js';
import type {
  CreateSharedServiceBookingInput, SharedServiceBooking, SharedServiceBookingStatus,
  SharedServicePaymentDecisionInput, SubmitSharedServiceTransferInput,
  UpdateSharedServiceBookingInput,
} from '../types/shared-service-booking.types.js';
import type { SharedServiceType } from '../types/shared-service.types.js';
import { AppError } from '../utils/AppError.js';

function handle(error: unknown, field = 'bookingReference'): never {
  const databaseError = error as { code?: string; column?: string } | null;
  const code = databaseError?.code;
  const column = databaseError?.column;
  if (code === '23505') throw AppError.conflict('A service booking or payment reference already exists');
  if (code === '23503') throw AppError.badRequest('The selected service availability is no longer valid');
  if (code === '23514') throw AppError.badRequest('Booking data does not satisfy the selected service requirements');
  if (code === '22P02') throw AppError.badRequest('Resource ID must be a UUID');
  if (code === '22001') {
    const path = column === 'receipt_public_id' ? 'receiptPublicId' : field;
    throw AppError.badRequest(`${path}: Value exceeds the maximum supported length`);
  }
  if (code === '22003') throw AppError.badRequest('bookingTotal: Calculated amount exceeds the maximum supported value');
  throw error;
}
export async function createCustomerSharedServiceBooking(type: SharedServiceType, customerId: string, input: CreateSharedServiceBookingInput) {
  try {
    const booking = await createSharedServiceBooking(type, customerId, input);
    if (!booking) throw AppError.notFound('Service booking could not be created');
    return booking;
  } catch (error) { return handle(error); }
}
export async function listCustomerSharedBookings(customerId: string, type: SharedServiceType) {
  try { return await listCustomerSharedServiceBookings(customerId, type); } catch (error) { return handle(error); }
}
export async function getCustomerSharedBooking(customerId: string, type: SharedServiceType, id: string) {
  try {
    const booking = await findCustomerSharedServiceBooking(customerId, type, id);
    if (!booking) throw AppError.notFound('Service booking not found');
    return booking;
  } catch (error) { return handle(error); }
}
export async function updateCustomerSharedBooking(type: SharedServiceType, id: string, customerId: string,
  input: UpdateSharedServiceBookingInput) {
  try {
    const booking = await updateCustomerSharedServiceBookingRecord(type, id, customerId, input);
    if (!booking) throw AppError.notFound('Service booking not found');
    return booking;
  } catch (error) { return handle(error); }
}
export async function submitCustomerSharedTransfer(type: SharedServiceType, id: string, customerId: string, input: SubmitSharedServiceTransferInput) {
  try {
    const booking = await createSharedServiceTransferPayment(type, id, customerId, input);
    if (!booking) throw AppError.notFound('Service booking not found');
    return booking;
  } catch (error) { return handle(error, 'receiptPublicId'); }
}
export async function initializeCustomerSharedPaystack(type: SharedServiceType, id: string, customerId: string, amount?: number) {
  try {
    const payment = await createSharedServicePaystackPaymentAttempt(type, id, customerId, amount);
    if (!payment) throw AppError.notFound('Service booking not found');
    return payment;
  } catch (error) { return handle(error, 'paymentReference'); }
}
export async function listManagedSharedBookings(type: SharedServiceType, includeTest = false) {
  try { return await listAdminSharedServiceBookings(type, includeTest); } catch (error) { return handle(error); }
}
export async function getManagedSharedBooking(type: SharedServiceType, id: string, includeTest = false) {
  try {
    const booking = await findAdminSharedServiceBooking(type, id, includeTest);
    if (!booking) throw AppError.notFound('Service booking not found');
    return booking;
  } catch (error) { return handle(error); }
}
export async function decideManagedSharedPayment(type: SharedServiceType, bookingId: string, paymentId: string,
  reviewerId: string, decision: SharedServicePaymentDecisionInput) {
  try {
    const booking = await decideAdminSharedServicePayment(type, bookingId, paymentId, reviewerId, decision);
    if (!booking) throw AppError.notFound('Service booking not found');
    return booking;
  } catch (error) { return handle(error); }
}
export async function updateManagedSharedBookingStatus(type: SharedServiceType, id: string, status: SharedServiceBookingStatus) {
  try {
    const booking = await updateAdminSharedServiceBookingStatus(type, id, status);
    if (!booking) throw AppError.notFound('Service booking not found');
    return booking;
  } catch (error) { return handle(error); }
}
