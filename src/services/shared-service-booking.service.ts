import {
  createSharedServiceBooking, createSharedServicePaystackPaymentAttempt, createSharedServiceTransferPayment,
  decideAdminSharedServicePayment, findAdminSharedServiceBooking, findCustomerSharedServiceBooking,
  listAdminSharedServiceBookings, listCustomerSharedServiceBookings, updateAdminSharedServiceBookingStatus,
} from '../repositories/shared-service-booking.repository.js';
import type {
  CreateSharedServiceBookingInput, SharedServiceBooking, SharedServiceBookingStatus,
  SharedServicePaymentDecisionInput, SubmitSharedServiceTransferInput,
} from '../types/shared-service-booking.types.js';
import type { SharedServiceType } from '../types/shared-service.types.js';
import { AppError } from '../utils/AppError.js';

function handle(error: unknown): never {
  const code = (error as { code?: string } | null)?.code;
  if (code === '23505') throw AppError.conflict('A service booking or payment reference already exists');
  if (code === '23503') throw AppError.badRequest('The selected service availability is no longer valid');
  if (code === '23514') throw AppError.badRequest('Booking data does not satisfy the selected service requirements');
  if (code === '22P02') throw AppError.badRequest('Resource ID must be a UUID');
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
export async function submitCustomerSharedTransfer(type: SharedServiceType, id: string, customerId: string, input: SubmitSharedServiceTransferInput) {
  try {
    const booking = await createSharedServiceTransferPayment(type, id, customerId, input);
    if (!booking) throw AppError.notFound('Service booking not found');
    return booking;
  } catch (error) { return handle(error); }
}
export async function initializeCustomerSharedPaystack(type: SharedServiceType, id: string, customerId: string, amount?: number) {
  try {
    const payment = await createSharedServicePaystackPaymentAttempt(type, id, customerId, amount);
    if (!payment) throw AppError.notFound('Service booking not found');
    return payment;
  } catch (error) { return handle(error); }
}
export async function listManagedSharedBookings(type: SharedServiceType) {
  try { return await listAdminSharedServiceBookings(type); } catch (error) { return handle(error); }
}
export async function getManagedSharedBooking(type: SharedServiceType, id: string) {
  try {
    const booking = await findAdminSharedServiceBooking(type, id);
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
