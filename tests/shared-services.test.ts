import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { calculatePeakOverlappingRentalQuantity, calculateSharedServiceFinancialSummary } from '../src/utils/shared-service-finance.js';
import { createSharedServiceBookingSchemaForType } from '../src/validators/shared-service.validator.js';

const migration = await readFile(new URL('../src/database/migrations/052_shared_service_catalog_and_availability.sql', import.meta.url), 'utf8');
const bookingMigration = await readFile(new URL('../src/database/migrations/053_shared_service_bookings_and_payments.sql', import.meta.url), 'utf8');
const slotOptionalMigration = await readFile(new URL('../src/database/migrations/054_shared_service_bookings_without_required_slots.sql', import.meta.url), 'utf8');
const bookingRepository = await readFile(new URL('../src/repositories/shared-service-booking.repository.ts', import.meta.url), 'utf8');
const availabilityRepository = await readFile(new URL('../src/repositories/shared-service-availability.repository.ts', import.meta.url), 'utf8');
const availabilityService = await readFile(new URL('../src/services/shared-service-availability.service.ts', import.meta.url), 'utf8');
const makeupRepository = await readFile(new URL('../src/repositories/makeup.repository.ts', import.meta.url), 'utf8');
const adminMakeupRoutes = await readFile(new URL('../src/routes/admin-makeup.routes.ts', import.meta.url), 'utf8');
const serviceRoutes = await readFile(new URL('../src/routes/shared-service.routes.ts', import.meta.url), 'utf8');
const adminServiceRoutes = await readFile(new URL('../src/routes/admin-shared-service.routes.ts', import.meta.url), 'utf8');
const customerBookingRoutes = await readFile(new URL('../src/routes/shared-service-booking.routes.ts', import.meta.url), 'utf8');
const adminBookingRoutes = await readFile(new URL('../src/routes/admin-shared-service-booking.routes.ts', import.meta.url), 'utf8');
const paystackService = await readFile(new URL('../src/services/shared-service-paystack.service.ts', import.meta.url), 'utf8');
const paystackRouter = await readFile(new URL('../src/routes/paystack.routes.ts', import.meta.url), 'utf8');

test('shared catalog retains Makeup rows and isolates add-ons, dates and slots by service type', () => {
  assert.match(migration, /ALTER TABLE makeup_services RENAME TO shared_services/);
  assert.match(migration, /service_type VARCHAR\(20\) NOT NULL DEFAULT 'makeup'/);
  assert.match(migration, /FOREIGN KEY \(service_id, service_type\) REFERENCES shared_services\(id, service_type\)/);
  assert.match(migration, /FOREIGN KEY \(availability_date_id, service_id, service_type, availability_date\)/);
  assert.match(makeupRepository, /service_type = 'makeup'/);
  assert.match(adminMakeupRoutes, /requireRole\('admin', 'super_admin'\)/);
});

test('catalog, customer service retrieval, availability, and admin management routes are mounted by their routers', () => {
  assert.match(serviceRoutes, /router\.get\('\/:type', listPublicServices\)/);
  assert.match(serviceRoutes, /router\.get\('\/:type\/:serviceId\/availability'/);
  assert.match(adminServiceRoutes, /router\.use\(requireAuth, requireRole\('admin', 'super_admin'\)\)/);
  assert.match(adminServiceRoutes, /availability\/dates\/bulk/);
  assert.match(customerBookingRoutes, /router\.use\(requireAuth, requireRole\('customer'\)\)/);
  assert.match(adminBookingRoutes, /router\.use\(requireAuth, requireRole\('admin', 'super_admin'\)\)/);
});

test('service booking pricing is calculated from stored catalog prices and rental overlap inventory', () => {
  assert.match(bookingRepository, /type === 'makeup'[\s\S]*quantity = numberOfPeople/);
  assert.match(bookingRepository, /type === 'videography'[\s\S]*quantity = durationHours/);
  assert.match(bookingRepository, /duration = minutesBetween\(startTime, endTime\) \/ 60; quantity = rentalQuantity/);
  assert.match(bookingRepository, /money\(unitPrice \* quantity \* duration\)/);
  assert.match(bookingRepository, /calculatePeakOverlappingRentalQuantity/);
  assert.match(bookingRepository, /used \+ rentalQuantity! > Number\(service\['available_quantity'\]\)/);
  assert.match(availabilityRepository, /MAX\(occupied_quantity\)/);
  assert.match(availabilityRepository, /b\.start_time < a\.end_time AND b\.end_time > a\.start_time/);
  assert.match(availabilityRepository, /b\.status <> 'cancelled'/);
  assert.doesNotMatch(bookingRepository, /input\.(?:total|price|startingPrice|depositPercentage)/);
});

test('rental inventory uses peak simultaneous reservations rather than adding sequential overlaps', () => {
  const existing = [
    { startTime: '10:00', endTime: '11:00', quantity: 5 },
    { startTime: '11:00', endTime: '12:00', quantity: 5 },
  ];
  assert.equal(calculatePeakOverlappingRentalQuantity(existing, '10:00', '12:00'), 5);
  assert.equal(calculatePeakOverlappingRentalQuantity([
    ...existing, { startTime: '10:30', endTime: '11:30', quantity: 4 },
  ], '10:00', '12:00'), 9);
  assert.equal(calculatePeakOverlappingRentalQuantity(existing, '12:00', '13:00'), 0);
});

test('all service types accept only their own booking inputs and no client prices', () => {
  const base = { serviceId: '9b1464a1-b842-4e04-874f-3919b7bc4e3e', availabilitySlotId: 'e5b3fe71-8f3e-4990-882f-f310c4a8fc3c' };
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ ...base, numberOfPeople: 2 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ ...base, numberOfPeople: 2, total: 100 }).success, false);
  assert.equal(createSharedServiceBookingSchemaForType('videography').safeParse({ ...base, durationHours: 2 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('rentals').safeParse({ ...base, bookingDate: '2026-12-20', startTime: '10:00', endTime: '12:30', rentalQuantity: 3 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('rentals').safeParse({ ...base, bookingDate: '2026-12-20', startTime: '12:30', endTime: '10:00', rentalQuantity: 3 }).success, false);
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ serviceId: base.serviceId, bookingDate: '2026-12-20', startTime: '10:00', numberOfPeople: 2 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('videography').safeParse({ serviceId: base.serviceId, bookingDate: '2026-12-20', startTime: '10:00', durationHours: 2 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('rentals').safeParse({ serviceId: base.serviceId, bookingDate: '2026-12-20', startTime: '10:00', endTime: '12:30', rentalQuantity: 3 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ serviceId: base.serviceId, numberOfPeople: 2 }).success, false);
  assert.match(slotOptionalMigration, /ALTER COLUMN availability_slot_id DROP NOT NULL/);
  assert.match(slotOptionalMigration, /ALTER COLUMN availability_date_id DROP NOT NULL/);
  assert.match(bookingRepository, /throw AppError\.conflict\('The selected date is blocked for this service'\)/);
  assert.match(bookingRepository, /bookingDate < studioNow\.date/);
  assert.match(bookingRepository, /start_time < \$5::time AND end_time > \$4::time/);
  assert.match(availabilityService, /status: 'all'/);
});

test('shared service deposits use the stored Photography percentage; paid amounts alone reduce balance', () => {
  assert.match(bookingRepository, /SELECT value FROM settings WHERE key = 'photography_deposit_percentage'/);
  assert.match(bookingRepository, /calculateStudioDeposit\(total, percentage\)/);
  const summary = calculateSharedServiceFinancialSummary(100_000, 20_000, [
    { amount: 20_000, actualAmount: null, paymentStatus: 'pending_approval' },
    { amount: 10_000, actualAmount: null, paymentStatus: 'rejected' },
    { amount: 25_000, actualAmount: 25_000, paymentStatus: 'paid' },
  ]);
  assert.equal(summary.totalPaidApproved, 25_000);
  assert.equal(summary.totalOutstanding, 75_000);
  assert.equal(calculateSharedServiceFinancialSummary(100, 20, [
    { amount: 120, actualAmount: 120, paymentStatus: 'paid' },
  ]).totalOutstanding, 0);
});

test('service payments use shared deposit minimum rules, separate records and verified actual amounts', () => {
  assert.match(bookingMigration, /CREATE TABLE service_booking_payments/);
  assert.match(bookingMigration, /actual_amount NUMERIC/);
  assert.match(bookingRepository, /toMinorUnits\(amount\) < toMinorUnits\(summary\.initialDepositRequired\)/);
  assert.match(bookingRepository, /The initial payment must be at least the configured initial deposit/);
  assert.doesNotMatch(bookingRepository, /isValidInitialStudioPaymentAmount/);
  assert.match(bookingRepository, /UPDATE service_booking_payments SET payment_status = 'paid', actual_amount = \$2/);
  assert.match(bookingRepository, /payment_status = 'pending_approval'/);
  assert.match(bookingRepository, /payment_method !== 'bank_transfer'/);
  assert.match(paystackService, /metadata: \{ sharedServiceBookingId: bookingId, sharedServicePaymentId: payment\.id, sharedServiceType: type \}/);
  assert.match(paystackService, /tx\.amount !== Math\.round\(payment\.amount \* 100\)/);
  assert.match(paystackService, /completeSharedServicePaystackPayment\(reference, 'paid', tx\.amount \/ 100\)/);
  assert.match(paystackRouter, /service-bookings\/verify\/:reference/);
});
