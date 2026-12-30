import { fromMinorUnits, toMinorUnits } from './studio-booking-finance.js';

export const BOOKING_REFUND_WITHHELD_PERCENTAGE = 20 as const;
export const BOOKING_REFUNDABLE_PERCENTAGE = 100 - BOOKING_REFUND_WITHHELD_PERCENTAGE;
export const ZERO_REFUND_ELIGIBILITY_NOTE = 'No monetary refund is available because the required booking deposit is non-refundable.';

export interface BookingRefundCalculationInput {
  bookingTotal: number;
  successfulCashPayments: number;
  rewardsUsed: number;
  priorSuccessfulRefunds?: number;
}

export interface BookingRefundCalculation {
  policyPercentage: number;
  withheldAmount: number;
  eligibleAmount: number;
  calculatedAmount: number;
}

export function hasPaidExactRequiredDeposit(
  requiredDeposit: number,
  successfulCashPayments: number,
  rewardsUsed: number,
): boolean {
  const deposit = toMinorUnits(requiredDeposit);
  return deposit > 0 && toMinorUnits(successfulCashPayments + rewardsUsed) === deposit;
}

export function canSubmitBookingRefundRequest(input: {
  calculatedAmount: number;
  requiredDeposit: number;
  successfulCashPayments: number;
  rewardsUsed: number;
}): boolean {
  return input.calculatedAmount > 0
    || hasPaidExactRequiredDeposit(input.requiredDeposit, input.successfulCashPayments, input.rewardsUsed);
}

/** Applies the shared booking refund policy using integer cents throughout. */
export function calculateBookingRefund(input: BookingRefundCalculationInput): BookingRefundCalculation {
  const total = Math.max(0, toMinorUnits(input.bookingTotal));
  const cash = Math.max(0, toMinorUnits(input.successfulCashPayments));
  const rewards = Math.max(0, toMinorUnits(input.rewardsUsed));
  const priorRefunds = Math.max(0, toMinorUnits(input.priorSuccessfulRefunds ?? 0));
  const withheld = Math.round(total * BOOKING_REFUND_WITHHELD_PERCENTAGE / 100);
  const eligible = cash + rewards - withheld;
  const beforePriorRefunds = Math.min(eligible, cash);
  const calculated = Math.max(0, beforePriorRefunds - priorRefunds);

  return {
    policyPercentage: BOOKING_REFUNDABLE_PERCENTAGE,
    withheldAmount: fromMinorUnits(withheld),
    eligibleAmount: fromMinorUnits(Math.max(0, eligible)),
    calculatedAmount: fromMinorUnits(calculated),
  };
}
