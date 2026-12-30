import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  allocateStudioPayment, calculateStudioBookingFinancialSummary, calculateStudioDeposit,
  isValidInitialStudioPaymentAmount, isWithinOutstandingStudioBalance,
} from '../src/utils/studio-booking-finance.ts';
import { matchesStudioPaystackPayment } from '../src/utils/studio-paystack.ts';
import { createDirectStudioBookingSchema } from '../src/validators/studio-booking.validator.ts';

const bookingRepository = await readFile(new URL('../src/repositories/studio-booking.repository.ts', import.meta.url), 'utf8');
const paystackService = await readFile(new URL('../src/services/studio-paystack.service.ts', import.meta.url), 'utf8');
const bookingController = await readFile(new URL('../src/controllers/studio-booking.controller.ts', import.meta.url), 'utf8');

test('initial deposit is 20 percent rounded to the nearest kobo', () => {
  assert.equal(calculateStudioDeposit(100_000), 20_000);
  assert.equal(calculateStudioDeposit(10_000.03), 2_000.01);
});

test('deposit calculation uses the configured percentage', () => {
  assert.equal(calculateStudioDeposit(100_000, 15), 15_000);
});

test('first Paystack payment accepts the deposit, higher amounts and the full booking total', () => {
  assert.equal(isValidInitialStudioPaymentAmount('paystack', 20_000, 20_000), true);
  assert.equal(isValidInitialStudioPaymentAmount('paystack', 50_000, 20_000), true);
  assert.equal(isValidInitialStudioPaymentAmount('paystack', 100_000, 20_000), true);
  assert.equal(isValidInitialStudioPaymentAmount('paystack', 19_999.99, 20_000), false);
  assert.equal(isWithinOutstandingStudioBalance(20_000, 100_000), true);
  assert.equal(isWithinOutstandingStudioBalance(50_000, 100_000), true);
  assert.equal(isWithinOutstandingStudioBalance(100_000, 100_000), true);
  assert.equal(isWithinOutstandingStudioBalance(100_000.01, 100_000), false);
});

test('direct booking requires a valid Paystack amount but ignores bank-transfer paymentAmount', () => {
  const booking = {
    serviceId: 'a8c2a123-4567-4abc-8def-123456789abc',
    bookingDate: '2030-05-20', bookedStartTime: '10:00',
    preferredLocation: 'Studio', numberOfPeople: 1,
  };
  assert.equal(createDirectStudioBookingSchema.safeParse({ ...booking, paymentMethod: 'paystack' }).success, false);
  assert.equal(createDirectStudioBookingSchema.safeParse({ ...booking, paymentMethod: 'paystack', paymentAmount: 20_000 }).success, true);
  assert.equal(createDirectStudioBookingSchema.safeParse({ ...booking, paymentMethod: 'bank_transfer', paymentAmount: -5 }).success, true);
  assert.match(bookingController, /if \(parsed\.data\.paymentMethod === 'paystack'\)/);
  assert.match(bookingController, /paymentAmount is intentionally ignored/);
});

test('first bank-transfer payment retains the exact-deposit rule', () => {
  assert.equal(isValidInitialStudioPaymentAmount('bank_transfer', 20_000, 20_000), true);
  assert.equal(isValidInitialStudioPaymentAmount('bank_transfer', 20_001, 20_000), false);
});

test('Paystack initializes the selected amount and persists the verified amount', () => {
  assert.match(paystackService, /amount: Math\.round\(payment\.amount \* 100\)/);
  assert.match(paystackService, /completeStudioPaystackPayment\(reference, 'paid', transaction\.amount \/ 100, feeAmount\)/);
  assert.match(bookingRepository, /actual_amount = \$2/);
  assert.match(bookingRepository, /SUM\(COALESCE\(sp\.actual_amount, sp\.amount\)\)/);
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

test('financial summary uses verified payment amounts as approved funds', () => {
  const summary = calculateStudioBookingFinancialSummary({
    shootCost: 100_000,
    includedPhotoAllowance: 10,
    additionalPhotoCount: 0,
    additionalPhotoRate: 3_000,
    totalPaidApproved: 60_000,
    paidShoot: 60_000,
    paidAdditionalPhotos: 0,
  });
  assert.equal(summary.totalPaidApproved, 60_000);
  assert.equal(summary.totalOutstanding, 40_000);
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
