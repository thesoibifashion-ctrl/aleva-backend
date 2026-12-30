import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { getStudioDateAndTime } from '../utils/studioTime.js';
import { calculateBookingRefund, canSubmitBookingRefundRequest, ZERO_REFUND_ELIGIBILITY_NOTE } from '../utils/booking-refund-calculation.js';
import { camelCaseBookkeepingResponse } from '../utils/bookkeeping-response.js';
import type { SharedServiceType } from '../types/shared-service.types.js';

type BookingType = 'studio' | 'shared_service';
type BookingRefundInput = { reason: string };

async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function loadBooking(client: PoolClient, bookingType: BookingType, bookingId: string, customerId: string, serviceType?: SharedServiceType) {
  const sql = bookingType === 'studio'
    ? `SELECT id,customer_id,status,is_test,submitted_at,booking_reference,initial_deposit_required,
         (COALESCE(shoot_cost_snapshot,booking_total,0)+COALESCE(additional_photo_charges,0)) AS total,
         booking_date::text AS booking_date,to_char(booked_start_time,'HH24:MI') AS start_time
       FROM studio_bookings WHERE id=$1 AND customer_id=$2 AND submitted_at IS NOT NULL FOR UPDATE`
    : `SELECT id,customer_id,status,is_test,booking_reference,initial_deposit_required,service_type,
         booking_total AS total,booking_date::text AS booking_date,to_char(start_time,'HH24:MI') AS start_time
       FROM service_bookings WHERE id=$1 AND customer_id=$2 AND service_type=$3 FOR UPDATE`;
  const result = bookingType === 'studio'
    ? await client.query(sql, [bookingId, customerId])
    : await client.query(sql, [bookingId, customerId, serviceType]);
  const booking = result.rows[0] as Record<string, unknown> | undefined;
  if (!booking || booking['is_test']) throw AppError.notFound('Booking not found');
  return booking;
}

function assertRefundLifecycleEligible(booking: Record<string, unknown>): void {
  if (!['pending_review', 'in_progress'].includes(String(booking['status']))) {
    throw AppError.conflict('This booking is no longer eligible for a refund request');
  }
  const now = getStudioDateAndTime();
  const date = String(booking['booking_date']);
  const time = String(booking['start_time']);
  if (date < now.date || (date === now.date && time <= now.time)) {
    throw AppError.conflict('Refund requests must be submitted before the booking starts');
  }
}

async function refundableSummary(client: PoolClient, bookingType: BookingType, booking: Record<string, unknown>) {
  const bookingId = String(booking['id']);
  const paymentTable = bookingType === 'studio' ? 'studio_booking_payments' : 'service_booking_payments';
  const payments = await client.query(`SELECT id,payment_method,payment_reference,COALESCE(actual_amount,amount) AS amount
    FROM ${paymentTable} WHERE booking_id=$1 AND payment_status='paid' ORDER BY created_at,id`, [bookingId]);
  const cashReceived = (payments.rows as Array<Record<string, unknown>>)
    .filter((payment) => payment['payment_method'] === 'paystack' || payment['payment_method'] === 'bank_transfer')
    .reduce((sum, payment) => sum + Number(payment['amount']), 0);
  const rewardsUsed = (payments.rows as Array<Record<string, unknown>>)
    .filter((payment) => payment['payment_method'] === 'rewards')
    .reduce((sum, payment) => sum + Number(payment['amount']), 0);
  const paidRefunds = await client.query(`SELECT COALESCE(sum(rp.amount),0) AS amount
    FROM bookkeeping_refund_payments rp JOIN bookkeeping_refunds r ON r.id=rp.refund_id
    WHERE r.booking_type=$1 AND r.booking_id=$2 AND rp.status='paid' AND rp.payment_method<>'rewards'`, [bookingType, bookingId]);
  const calculation = calculateBookingRefund({
    bookingTotal: Number(booking['total']),
    successfulCashPayments: cashReceived,
    rewardsUsed,
    priorSuccessfulRefunds: Number((paidRefunds.rows[0] as { amount: number }).amount),
  });
  return { cashReceived, rewardsUsed, ...calculation, payments: payments.rows };
}

async function refundDetail(client: PoolClient, refundId: string) {
  const result = await client.query(`SELECT r.*,json_build_object(
      'id',rp.id,'amount',rp.amount,'paidOn',rp.paid_on,'paymentMethod',rp.payment_method,
      'financialAccountId',rp.financial_account_id,'sourcePaymentId',rp.source_payment_id,
      'status',rp.status,'proofUrl',rp.proof_url,'createdAt',rp.created_at,'updatedAt',rp.updated_at
    ) AS payment
    FROM bookkeeping_refunds r LEFT JOIN bookkeeping_refund_payments rp ON rp.refund_id=r.id
    WHERE r.id=$1 ORDER BY rp.created_at,rp.id`, [refundId]);
  if (!result.rows[0]) return null;
  const first = result.rows[0] as Record<string, unknown>;
  const payments = result.rows.map((row) => (row as Record<string, unknown>)['payment']).filter(Boolean);
  const { payment: _payment, ...refund } = first;
  const response = camelCaseBookkeepingResponse({ ...refund, payments }) as Record<string, unknown>;
  response['eligibilityNote'] = Number(response['amount']) === 0 ? ZERO_REFUND_ELIGIBILITY_NOTE : null;
  return response;
}

export async function createCustomerBookingRefundRequest(
  bookingType: BookingType, bookingId: string, customerId: string, reason: string, serviceType?: SharedServiceType,
) {
  return transaction(async (client) => {
    const booking = await loadBooking(client, bookingType, bookingId, customerId, serviceType);
    assertRefundLifecycleEligible(booking);
    const existing = await client.query(`SELECT id FROM bookkeeping_refunds
      WHERE booking_type=$1 AND booking_id=$2 AND status IN ('pending','approved','processing') LIMIT 1`, [bookingType, bookingId]);
    if (existing.rows[0]) throw AppError.conflict('A refund request is already active for this booking');
    const summary = await refundableSummary(client, bookingType, booking);
    const requestAllowed = canSubmitBookingRefundRequest({
      calculatedAmount: summary.calculatedAmount,
      requiredDeposit: Number(booking['initial_deposit_required']),
      successfulCashPayments: summary.cashReceived,
      rewardsUsed: summary.rewardsUsed,
    });
    if (!requestAllowed) {
      throw AppError.conflict('No eligible refundable amount is available for this booking');
    }
    const key = `refund-request-${randomUUID()}`;
    const inserted = await client.query(`INSERT INTO bookkeeping_refunds
      (booking_type,booking_id,amount,policy_percentage,calculated_amount,exceeds_received,reason,idempotency_key,recorded_by)
      VALUES($1,$2,$3,$4,$5,false,$6,$7,$8) RETURNING id`,
      [bookingType,bookingId,summary.calculatedAmount,summary.policyPercentage,summary.calculatedAmount,reason.trim(),key,customerId]);
    const id = (inserted.rows[0] as { id: string }).id;
    await client.query(`INSERT INTO bookkeeping_activity(actor_id,action,entity_type,entity_id,details)
      VALUES($1,'refund_requested','refund',$2,$3::jsonb)`,
    [customerId,id,JSON.stringify({ bookingType, bookingId, eligibleAmount: summary.calculatedAmount })]);
    return refundDetail(client, id);
  });
}

export async function listCustomerBookingRefundRequests(
  bookingType: BookingType, bookingId: string, customerId: string, serviceType?: SharedServiceType,
) {
  return transaction(async (client) => {
    await loadBooking(client, bookingType, bookingId, customerId, serviceType);
    const result = await client.query(`SELECT id FROM bookkeeping_refunds WHERE booking_type=$1 AND booking_id=$2
      AND recorded_by=$3 ORDER BY created_at DESC`, [bookingType, bookingId, customerId]);
    return Promise.all((result.rows as { id: string }[]).map((row) => refundDetail(client, row.id)));
  });
}

