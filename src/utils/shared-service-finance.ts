import { toMinorUnits, fromMinorUnits } from './studio-booking-finance.js';
import type { SharedServiceFinancialSummary } from '../types/shared-service-booking.types.js';

export function calculateSharedServiceFinancialSummary(
  totalBookingCost: number,
  initialDepositRequired: number,
  payments: Array<{ amount: number; actualAmount: number | null; paymentStatus: string }>,
): SharedServiceFinancialSummary {
  const totalMinor = Math.max(0, toMinorUnits(totalBookingCost));
  const deposit = fromMinorUnits(Math.max(0, toMinorUnits(initialDepositRequired)));
  const paidMinor = payments.reduce((sum, payment) => payment.paymentStatus === 'paid'
    ? sum + toMinorUnits(payment.actualAmount ?? payment.amount) : sum, 0);
  return {
    totalBookingCost: fromMinorUnits(totalMinor),
    initialDepositRequired: deposit,
    totalPaidApproved: fromMinorUnits(Math.max(0, paidMinor)),
    totalOutstanding: fromMinorUnits(Math.max(0, totalMinor - paidMinor)),
  };
}

export function resolveSharedServicePaymentAmount(
  requestedAmount: number | undefined,
  firstPayment: boolean,
  summary: SharedServiceFinancialSummary,
): number {
  return requestedAmount ?? (firstPayment ? summary.initialDepositRequired : summary.totalOutstanding);
}

export function calculatePeakOverlappingRentalQuantity(
  bookings: Array<{ startTime: string; endTime: string; quantity: number }>,
  requestedStart: string,
  requestedEnd: string,
): number {
  const events: Array<{ time: string; delta: number; order: number }> = [];
  for (const booking of bookings) {
    if (booking.startTime >= requestedEnd || booking.endTime <= requestedStart) continue;
    events.push({ time: booking.startTime < requestedStart ? requestedStart : booking.startTime, delta: booking.quantity, order: 1 });
    events.push({ time: booking.endTime > requestedEnd ? requestedEnd : booking.endTime, delta: -booking.quantity, order: 0 });
  }
  events.sort((left, right) => left.time.localeCompare(right.time) || left.order - right.order);
  let current = 0;
  let peak = 0;
  for (const event of events) {
    current += event.delta;
    peak = Math.max(peak, current);
  }
  return peak;
}
