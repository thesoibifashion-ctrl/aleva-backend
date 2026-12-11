import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  calculateStudioBookingFinancialSummary,
  isWithinOutstandingStudioBalance,
} from '../src/utils/studio-booking-finance.js';

const repository = await readFile(new URL('../src/repositories/studio-booking.repository.ts', import.meta.url), 'utf8');
const bookingRoutes = await readFile(new URL('../src/routes/studio-booking.routes.ts', import.meta.url), 'utf8');
const paystackRoutes = await readFile(new URL('../src/routes/paystack.routes.ts', import.meta.url), 'utf8');
const paystackService = await readFile(new URL('../src/services/studio-paystack.service.ts', import.meta.url), 'utf8');
const ledgerMigration = await readFile(new URL('../src/database/migrations/043_studio_booking_payment_ledger.sql', import.meta.url), 'utf8');
const bookingTypes = await readFile(new URL('../src/types/studio-booking.types.ts', import.meta.url), 'utf8');

const summary = (totalPaidApproved: number, additionalPhotoCharges = 0) => calculateStudioBookingFinancialSummary({
  shootCost: 100_000,
  includedPhotoAllowance: 10,
  additionalPhotoCount: additionalPhotoCharges ? 2 : 0,
  additionalPhotoRate: 3_000,
  additionalPhotoCharges,
  totalPaidApproved,
  paidShoot: Math.min(totalPaidApproved, 100_000),
  paidAdditionalPhotos: Math.max(0, totalPaidApproved - 100_000),
});

test('ledger schema supports multiple distinct payment rows for one booking', () => {
  assert.match(ledgerMigration, /DROP CONSTRAINT studio_bookings_payment_booking_id_key|DROP CONSTRAINT studio_booking_payments_booking_id_key/);
  assert.match(ledgerMigration, /CREATE UNIQUE INDEX idx_studio_booking_payments_reference/);
  assert.match(ledgerMigration, /CREATE INDEX idx_studio_booking_payments_booking_created/);
  assert.match(repository, /INSERT INTO studio_booking_payments \([\s\S]*?paymentId, bookingId, method, reference, amount/);
});

test('approved initial and subsequent payments reduce the same booking balance cumulatively', () => {
  assert.equal(summary(40_000).totalOutstanding, 60_000);
  assert.equal(summary(70_000).totalOutstanding, 30_000);
  assert.equal(isWithinOutstandingStudioBalance(30_000, summary(70_000).totalOutstanding), true);
  assert.equal(summary(100_000).totalOutstanding, 0);
  assert.match(repository, /SUM\(COALESCE\(actual_amount, amount\)\)[\s\S]*payment_status = 'paid'/);
  assert.match(repository, /calculateStudioBookingFinancialSummary\([\s\S]*?const outstanding = currentFinancialSummary\.totalOutstanding/);
});

test('pending bank transfer is excluded from paid total and prevents another active initialization', () => {
  const withOnlyDepositApproved = summary(40_000);
  assert.equal(withOnlyDepositApproved.totalOutstanding, 60_000);
  assert.match(repository, /payment_status IN \('initializing', 'pending', 'pending_approval'\)[\s\S]*has_active_payment/);
  assert.match(repository, /if \(Number\(totals\['has_active_payment'\]\) > 0\)/);
});

test('rejected payments remain in history but do not prevent a later attempt', () => {
  assert.match(repository, /payment_status IN \('paid', 'initializing', 'pending', 'pending_approval'\)\) AS has_payment/);
  assert.match(repository, /payment_status IN \('initializing', 'pending', 'pending_approval'\)\) AS has_active_payment/);
  assert.match(repository, /payment_status = 'pending_approval'[\s\S]*UPDATE studio_booking_payments SET payment_status/);
  assert.match(repository, /payment_status = \$2::varchar\(20\)[\s\S]*WHERE id = \$1/);
});

test('new bank-transfer receipts create separate records and admin review locks the selected payment', () => {
  assert.match(bookingRoutes, /router\.post\('\/:id\/payments', submitBookingPaymentProof\)/);
  assert.match(repository, /createStudioPaymentAttemptInTransaction\(client, id, customerId, 'bank_transfer', input\.amount/);
  assert.match(repository, /receiptUrl: input\.receiptUrl, receiptPublicId: input\.receiptPublicId/);
  assert.match(repository, /WHERE booking_id = \$1 AND \(\$2::uuid IS NULL OR id = \$2\)[\s\S]*FOR UPDATE/);
  assert.match(repository, /Specify paymentId when more than one bank transfer is pending review/);
});

test('each Paystack payment has its own reference and is verified against its payment metadata', () => {
  assert.match(paystackRoutes, /router\.post\('\/studio\/bookings\/:id\/initialize'/);
  assert.match(paystackRoutes, /router\.get\('\/studio\/verify\/:reference'/);
  assert.match(paystackService, /metadata: \{ studioBookingId: bookingId, studioPaymentId: payment\.id \}/);
  assert.match(repository, /WHERE payment_reference = \$1 AND payment_method = 'paystack'/);
  assert.match(paystackService, /transaction\.metadata\?\.studioPaymentId === payment\.id/);
  assert.match(repository, /UPDATE studio_booking_payments SET payment_status = 'paid', actual_amount = \$2/);
});

test('additional-photo charges are included in outstanding and fully paid bookings cannot initialize again', () => {
  assert.equal(summary(100_000, 6_000).totalOutstanding, 6_000);
  assert.equal(summary(106_000, 6_000).totalOutstanding, 0);
  assert.match(repository, /if \(outstanding <= 0\) throw AppError\.conflict\('Studio booking is fully paid'\)/);
  assert.match(repository, /Payment amount exceeds the outstanding booking balance/);
});

test('customer booking contract exposes individual payment records and financial summary', () => {
  assert.match(bookingTypes, /payments: StudioBookingPayment\[\]/);
  assert.match(bookingTypes, /amount: number/);
  assert.match(bookingTypes, /actualAmount: number \| null/);
  assert.match(bookingTypes, /paymentStatus: 'unpaid' \| 'initializing' \| 'pending' \| 'pending_approval' \| 'paid' \| 'rejected' \| 'failed'/);
  assert.match(bookingTypes, /financialSummary: StudioBookingFinancialSummary \| null/);
});
