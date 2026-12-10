import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { studioBookingPaymentDecisionSchema } from '../src/validators/studio-booking.validator.js';
import { updateStudioBookingStatusSchema } from '../src/validators/studio-booking-admin.validator.js';

const repository = await readFile(new URL('../src/repositories/studio-booking.repository.ts', import.meta.url), 'utf8');
const adminRoutes = await readFile(new URL('../src/routes/admin-studio.routes.ts', import.meta.url), 'utf8');
const migration033 = await readFile(new URL('../src/database/migrations/033_studio_bookings.sql', import.meta.url), 'utf8');
const migration040 = await readFile(new URL('../src/database/migrations/040_studio_hourly_availability.sql', import.meta.url), 'utf8');
const migration047 = await readFile(new URL('../src/database/migrations/047_studio_booking_status_values.sql', import.meta.url), 'utf8');

test('manual payment decisions explicitly type the shared status parameter and target the locked payment only', () => {
  assert.match(repository, /payment_status = \$2::varchar\(20\)/);
  assert.match(repository, /CASE WHEN \$2::varchar\(20\) = 'paid'::varchar\(20\) THEN now\(\) ELSE NULL END/);
  assert.match(repository, /AND payment_status = 'pending_approval'[\s\S]*?FOR UPDATE/);
  assert.match(repository, /payment_method !== 'bank_transfer'/);
  assert.match(repository, /actual_amount = CASE WHEN \$2::varchar\(20\) = 'paid'[\s\S]*?THEN \$5::numeric ELSE NULL END/);
  assert.equal(studioBookingPaymentDecisionSchema.safeParse({ paymentStatus: 'paid', actualAmount: 35000 }).success, true);
  assert.equal(studioBookingPaymentDecisionSchema.safeParse({ paymentStatus: 'paid' }).success, false);
  assert.equal(studioBookingPaymentDecisionSchema.safeParse({ paymentStatus: 'rejected', paymentRejectionReason: 'Invalid receipt' }).success, true);
});

test('booking status migration removes the stale inline constraint and keeps an explicit supported-value check', () => {
  assert.match(migration033, /status IN \('draft', 'pending_review'\)/);
  assert.match(migration040, /status IN \('pending_review', 'in_progress', 'completed'\)/);
  assert.match(migration047, /DROP CONSTRAINT IF EXISTS studio_bookings_status_check/);
  assert.match(migration047, /CHECK \(status IN \('draft', 'pending_review', 'in_progress', 'completed'\)\)/);
  assert.doesNotMatch(migration047, /DROP CONSTRAINT[^;]*status_submission_check/);
  for (const status of ['pending_review', 'in_progress', 'completed']) {
    assert.equal(updateStudioBookingStatusSchema.safeParse({ status }).success, true);
  }
  for (const status of ['draft', 'cancelled', 'unknown']) {
    assert.equal(updateStudioBookingStatusSchema.safeParse({ status }).success, false);
  }
});

test('admin payment and booking-status routes retain role authorization', () => {
  assert.match(adminRoutes, /router\.use\(requireAuth\)/);
  assert.match(adminRoutes, /router\.use\(requireRole\('admin', 'super_admin'\)\)/);
  assert.match(adminRoutes, /router\.patch\('\/bookings\/:id\/payment'/);
  assert.match(adminRoutes, /router\.patch\('\/bookings\/:id\/status'/);
});

test('customer booking submission and bank-transfer payment proof workflows remain wired', () => {
  assert.match(repository, /export async function createDirectStudioBooking/);
  assert.match(repository, /export async function submitStudioBookingDraft/);
  assert.match(repository, /export async function submitStudioBookingPaymentProof/);
  assert.match(repository, /paymentStatus: 'pending_approval', receiptUrl: input\.receiptUrl/);
});
