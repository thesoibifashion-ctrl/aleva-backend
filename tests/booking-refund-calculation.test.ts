import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOKING_REFUND_WITHHELD_PERCENTAGE, calculateBookingRefund, canSubmitBookingRefundRequest, hasPaidExactRequiredDeposit } from '../src/utils/booking-refund-calculation.js';

test('the booking refund policy keeps 20 percent and records an 80 percent refundable share', () => {
  assert.equal(BOOKING_REFUND_WITHHELD_PERCENTAGE, 20);
  assert.equal(calculateBookingRefund({ bookingTotal: 100_000, successfulCashPayments: 100_000, rewardsUsed: 0 }).policyPercentage, 80);
});

test('a fully paid 100,000 booking refunds 80,000', () => {
  assert.equal(calculateBookingRefund({ bookingTotal: 100_000, successfulCashPayments: 100_000, rewardsUsed: 0 }).calculatedAmount, 80_000);
});

test('50,000 cash paid on a 100,000 booking refunds 30,000', () => {
  assert.equal(calculateBookingRefund({ bookingTotal: 100_000, successfulCashPayments: 50_000, rewardsUsed: 0 }).calculatedAmount, 30_000);
});

test('10,000 cash paid on a 100,000 booking refunds zero', () => {
  assert.equal(calculateBookingRefund({ bookingTotal: 100_000, successfulCashPayments: 10_000, rewardsUsed: 0 }).calculatedAmount, 0);
});

test('an exact 20 percent required deposit is identifiable even when the refund amount is zero', () => {
  assert.equal(calculateBookingRefund({ bookingTotal: 100_000, successfulCashPayments: 20_000, rewardsUsed: 0 }).calculatedAmount, 0);
  assert.equal(hasPaidExactRequiredDeposit(20_000, 20_000, 0), true);
  assert.equal(hasPaidExactRequiredDeposit(20_000, 19_999.99, 0), false);
  assert.equal(canSubmitBookingRefundRequest({ calculatedAmount: 0, requiredDeposit: 20_000, successfulCashPayments: 20_000, rewardsUsed: 0 }), true);
  assert.equal(canSubmitBookingRefundRequest({ calculatedAmount: 0, requiredDeposit: 20_000, successfulCashPayments: 19_999.99, rewardsUsed: 0 }), false);
});

test('rewards increase eligibility but are never paid out as cash', () => {
  assert.equal(calculateBookingRefund({ bookingTotal: 100_000, successfulCashPayments: 80_000, rewardsUsed: 20_000 }).calculatedAmount, 80_000);
});

test('prior successful refunds reduce the new eligible payout and the result never goes below zero', () => {
  assert.equal(calculateBookingRefund({ bookingTotal: 100_000, successfulCashPayments: 100_000, rewardsUsed: 0, priorSuccessfulRefunds: 25_000 }).calculatedAmount, 55_000);
  assert.equal(calculateBookingRefund({ bookingTotal: 100_000, successfulCashPayments: 50_000, rewardsUsed: 0, priorSuccessfulRefunds: 50_000 }).calculatedAmount, 0);
});
