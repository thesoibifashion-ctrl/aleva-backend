import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateStudioPayment, calculateStudioBookingFinancialSummary, calculateStudioDeposit,
} from '../src/utils/studio-booking-finance.ts';
import { matchesStudioPaystackPayment } from '../src/utils/studio-paystack.ts';

test('initial deposit is 20 percent rounded to the nearest kobo', () => {
  assert.equal(calculateStudioDeposit(100_000), 20_000);
  assert.equal(calculateStudioDeposit(10_000.03), 2_000.01);
});

test('deposit calculation uses the configured percentage', () => {
  assert.equal(calculateStudioDeposit(100_000, 15), 15_000);
});

test('financial summary retains shoot balance and charges additional photos', () => {
  const summary = calculateStudioBookingFinancialSummary({
    shootCost: 100_000,
    includedPhotoAllowance: 10,
    additionalPhotoCount: 3,
    additionalPhotoRate: 3_000,
    totalPaidApproved: 20_000,
    paidShoot: 20_000,
    paidAdditionalPhotos: 0,
  });
  assert.deepEqual(summary, {
    originalShootCost: 100_000,
    initialDepositRequired: 20_000,
    totalPaidApproved: 20_000,
    remainingShootBalance: 80_000,
    includedPhotoAllowance: 10,
    additionalPhotoCount: 3,
    additionalPhotoRate: 3_000,
    additionalPhotoCharges: 9_000,
    additionalPhotoBalance: 9_000,
    totalBookingCost: 109_000,
    totalOutstanding: 89_000,
  });
});

test('payment allocation applies funds to shoot before additional photos', () => {
  assert.deepEqual(allocateStudioPayment(25_000, 20_000, 9_000), [
    { component: 'shoot', amount: 20_000 },
    { component: 'additional_photos', amount: 5_000 },
  ]);
  assert.throws(() => allocateStudioPayment(10_000, 4_000, 5_000), /exceeds/);
});

test('Paystack payment matching requires the exact reference, metadata, amount and NGN currency', () => {
  const expected = { paymentId: 'payment-id', bookingId: 'booking-id', amountKobo: 2_000_000, reference: 'ALEVA-STUDIO-1' };
  const transaction = {
    status: 'success', amount: 2_000_000, currency: 'NGN', reference: 'ALEVA-STUDIO-1',
    metadata: { studioBookingId: 'booking-id', studioPaymentId: 'payment-id' },
  };
  assert.equal(matchesStudioPaystackPayment(expected, transaction), true);
  assert.equal(matchesStudioPaystackPayment(expected, { ...transaction, amount: 1_999_999 }), false);
  assert.equal(matchesStudioPaystackPayment(expected, { ...transaction, currency: 'USD' }), false);
  assert.equal(matchesStudioPaystackPayment(expected, { ...transaction, reference: 'OTHER' }), false);
  assert.equal(matchesStudioPaystackPayment(expected, { ...transaction, metadata: { studioBookingId: 'other' } }), false);
});
