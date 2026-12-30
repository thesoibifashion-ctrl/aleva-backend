import axios from 'axios';
import { env } from '../config/env.js';
import {
  completeSharedServicePaystackPayment, findSharedServicePaystackPaymentByReference,
  saveSharedServicePaystackInitialization,
} from '../repositories/shared-service-booking.repository.js';
import { initializeCustomerSharedPaystack } from './shared-service-booking.service.js';
import { AppError } from '../utils/AppError.js';
import type { SharedServiceType } from '../types/shared-service.types.js';

const paystack = axios.create({ baseURL: 'https://api.paystack.co', timeout: 15_000,
  headers: { Authorization: `Bearer ${env.paystackSecretKey}` } });
interface Transaction {
  status: string; reference: string; amount: number; currency: string; fees?: number;
  metadata?: Record<string, unknown>;
}
export async function initializeSharedServicePaystack(type: SharedServiceType, bookingId: string, customerId: string, amount?: number) {
  if (!env.paystackRedirectUrl) throw new AppError('Missing required environment variable: PAYSTACK_REDIRECT_URL');
  const payment = await initializeCustomerSharedPaystack(type, bookingId, customerId, amount);
  try {
    const response = await paystack.post<{ status: boolean; data: { reference: string; access_code: string; authorization_url: string } }>(
      '/transaction/initialize', {
        email: payment.customerEmail, amount: Math.round(payment.amount * 100), currency: 'NGN',
        reference: payment.reference, callback_url: env.paystackRedirectUrl,
        metadata: { sharedServiceBookingId: bookingId, sharedServicePaymentId: payment.id, sharedServiceType: type },
      });
    const result = response.data.data;
    if (!response.data.status || result.reference !== payment.reference || !result.access_code || !result.authorization_url) {
      throw AppError.badRequest('Paystack did not return a valid service payment initialization');
    }
    await saveSharedServicePaystackInitialization(payment.id, { authorizationUrl: result.authorization_url, accessCode: result.access_code });
    return { paymentId: payment.id, amount: payment.amount, reference: payment.reference,
      accessCode: result.access_code, authorizationUrl: result.authorization_url };
  } catch (error) {
    throw error;
  }
}
export async function verifySharedServicePaystack(reference: string) {
  const payment = await findSharedServicePaystackPaymentByReference(reference);
  if (!payment) throw AppError.notFound('Service payment reference not found');
  if (payment.status === 'paid') return { paymentId: payment.id, ...(payment.isTest ? {} : { bookingId: payment.bookingId }),
    paymentStatus: 'paid' as const, amount: payment.amount, currency: 'NGN' as const };
  const response = await paystack.get<{ status: boolean; data: Transaction }>(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (!response.data.status) throw AppError.badRequest('Paystack verification request failed');
  const tx = response.data.data;
  if (tx.reference !== reference || tx.metadata?.sharedServiceBookingId !== payment.bookingId
      || tx.metadata?.sharedServicePaymentId !== payment.id || tx.metadata?.sharedServiceType !== payment.type) {
    throw AppError.badRequest('Paystack reference does not match the service booking payment');
  }
  if (tx.currency?.toUpperCase() !== 'NGN' || tx.amount !== Math.round(payment.amount * 100)) {
    throw AppError.badRequest('Paystack amount or currency does not match the initiated service payment');
  }
  if (tx.status === 'success') {
    const feeAmount = Number.isFinite(tx.fees) && (tx.fees ?? -1) >= 0 ? tx.fees! / 100 : undefined;
    const result = await completeSharedServicePaystackPayment(reference, 'paid', tx.amount / 100, feeAmount);
    return { paymentId: result.id, ...(payment.isTest ? {} : { bookingId: result.bookingId }),
      paymentStatus: result.status === 'paid' ? 'paid' as const : 'pending' as const, amount: tx.amount / 100, currency: 'NGN' as const };
  }
  if (tx.status === 'failed') {
    const result = await completeSharedServicePaystackPayment(reference, 'failed');
    return { paymentId: result.id, ...(payment.isTest ? {} : { bookingId: result.bookingId }), paymentStatus: 'failed' as const, amount: payment.amount, currency: 'NGN' as const };
  }
  return { paymentId: payment.id, ...(payment.isTest ? {} : { bookingId: payment.bookingId }), paymentStatus: 'pending' as const, amount: payment.amount, currency: 'NGN' as const };
}
export async function handleSharedServicePaystackWebhook(event: string, data: Record<string, unknown>) {
  if (!['charge.success', 'charge.failed'].includes(event)) return;
  const reference = data['reference'];
  if (typeof reference === 'string' && reference.startsWith('ALEVA-SERVICE-PAY-')) await verifySharedServicePaystack(reference);
}
