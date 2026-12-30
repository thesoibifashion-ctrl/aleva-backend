import axios from 'axios';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import {
  completeStudioPaystackPayment, createStudioPaystackPaymentAttempt,
  findStudioPaystackPaymentByReference, saveStudioPaystackInitialization,
} from '../repositories/studio-booking.repository.js';
import { matchesStudioPaystackPayment, type StudioPaystackTransaction } from '../utils/studio-paystack.js';

const paystackHttp = axios.create({
  baseURL: 'https://api.paystack.co',
  timeout: 15_000,
  headers: { Authorization: `Bearer ${env.paystackSecretKey}` },
});

export async function initializeStudioBookingPayment(
  bookingId: string,
  customerId: string,
  amount?: number,
): Promise<{ paymentId: string; amount: number; reference: string; accessCode: string; authorizationUrl: string }> {
  if (!env.paystackRedirectUrl) {
    throw new AppError('Missing required environment variable: PAYSTACK_REDIRECT_URL');
  }
  const payment = await createStudioPaystackPaymentAttempt(bookingId, customerId, amount);
  if (!payment) throw AppError.notFound('Studio booking not found');
  try {
    const response = await paystackHttp.post<{ status: boolean; data: {
      reference: string; access_code: string; authorization_url: string;
    } }>('/transaction/initialize', {
      email: payment.customerEmail,
      amount: Math.round(payment.amount * 100),
      currency: 'NGN',
      reference: payment.reference,
      callback_url: env.paystackRedirectUrl,
      metadata: { studioBookingId: bookingId, studioPaymentId: payment.id },
    });
    const result = response.data.data;
    if (!response.data.status || result.reference !== payment.reference || !result.access_code || !result.authorization_url) {
      throw AppError.badRequest('Paystack did not return a valid Studio payment initialization');
    }
    await saveStudioPaystackInitialization(payment.id, {
      authorizationUrl: result.authorization_url,
      accessCode: result.access_code,
    });
    return {
      paymentId: payment.id, amount: payment.amount, reference: payment.reference,
      accessCode: result.access_code, authorizationUrl: result.authorization_url,
    };
  } catch (error) { throw error; }
}

export async function verifyStudioBookingPayment(reference: string): Promise<{
  paymentId: string; bookingId?: string; paymentStatus: 'paid' | 'pending' | 'failed'; amount: number; currency: 'NGN';
}> {
  const payment = await findStudioPaystackPaymentByReference(reference);
  if (!payment) throw AppError.notFound('Studio payment reference not found');
  if (payment.status === 'paid') {
    return { paymentId: payment.id, ...(payment.isTest ? {} : { bookingId: payment.bookingId }), paymentStatus: 'paid', amount: payment.amount, currency: 'NGN' };
  }
  const response = await paystackHttp.get<{ status: boolean; data: StudioPaystackTransaction }>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
  if (!response.data.status) throw AppError.badRequest('Paystack verification request failed');
  const transaction = response.data.data;
  const validIdentity = transaction.reference === reference
    && transaction.metadata?.studioBookingId === payment.bookingId
    && transaction.metadata?.studioPaymentId === payment.id;
  if (!validIdentity) throw AppError.badRequest('Paystack payment reference does not match the Studio booking payment');
  if (transaction.currency !== 'NGN' || transaction.amount !== Math.round(payment.amount * 100)) {
    throw AppError.badRequest('Paystack payment amount or currency does not match the Studio payment');
  }

  if (transaction.status === 'success') {
    if (!matchesStudioPaystackPayment({
      paymentId: payment.id, bookingId: payment.bookingId,
      amountKobo: Math.round(payment.amount * 100), reference,
    }, transaction)) throw AppError.badRequest('Paystack transaction is not a successful Studio payment');
    const feeAmount = Number.isFinite(transaction.fees) && (transaction.fees ?? -1) >= 0 ? transaction.fees! / 100 : undefined;
    const completed = await completeStudioPaystackPayment(reference, 'paid', transaction.amount / 100, feeAmount);
    return {
      paymentId: completed.id, ...(payment.isTest ? {} : { bookingId: completed.bookingId }),
      paymentStatus: completed.status === 'paid' ? 'paid' : 'pending', amount: payment.amount, currency: 'NGN',
    };
  }
  if (transaction.status === 'failed') {
    const completed = await completeStudioPaystackPayment(reference, 'failed');
    return {
      paymentId: completed.id, ...(payment.isTest ? {} : { bookingId: completed.bookingId }),
      paymentStatus: 'failed', amount: payment.amount, currency: 'NGN',
    };
  }
  return { paymentId: payment.id, ...(payment.isTest ? {} : { bookingId: payment.bookingId }), paymentStatus: 'pending', amount: payment.amount, currency: 'NGN' };
}

export async function handleStudioPaystackWebhook(event: string, data: Record<string, unknown>): Promise<void> {
  if (!['charge.success', 'charge.failed'].includes(event)) return;
  const reference = data['reference'];
  if (typeof reference !== 'string' || !reference.startsWith('ALEVA-STUDIO-')) return;
  await verifyStudioBookingPayment(reference);
}
