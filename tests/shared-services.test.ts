import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { calculatePeakOverlappingRentalQuantity, calculateSharedServiceFinancialSummary, resolveSharedServicePaymentAmount } from '../src/utils/shared-service-finance.js';
import { createSharedServiceBookingSchemaForType, updateSharedServiceBookingSchemaForType } from '../src/validators/shared-service.validator.js';
import { isSharedServiceDateUnavailable } from '../src/utils/shared-service-availability.js';
import { firstValidationIssueMessage } from '../src/utils/validation.js';

const migration = await readFile(new URL('../src/database/migrations/052_shared_service_catalog_and_availability.sql', import.meta.url), 'utf8');
const bookingMigration = await readFile(new URL('../src/database/migrations/053_shared_service_bookings_and_payments.sql', import.meta.url), 'utf8');
const slotOptionalMigration = await readFile(new URL('../src/database/migrations/054_shared_service_bookings_without_required_slots.sql', import.meta.url), 'utf8');
const referenceLengthMigration = await readFile(new URL('../src/database/migrations/055_shared_service_reference_lengths.sql', import.meta.url), 'utf8');
const contactFieldsMigration = await readFile(new URL('../src/database/migrations/056_shared_service_booking_contact_fields.sql', import.meta.url), 'utf8');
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
  const base = { serviceId: '9b1464a1-b842-4e04-874f-3919b7bc4e3e', bookingDate: '2026-12-20', startTime: '10:00' };
  const legacySlot = 'e5b3fe71-8f3e-4990-882f-f310c4a8fc3c';
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ ...base, numberOfPeople: 2 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ ...base, numberOfPeople: 2, total: 100 }).success, false);
  assert.equal(createSharedServiceBookingSchemaForType('videography').safeParse({ ...base, durationHours: 2 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('rentals').safeParse({ ...base, endTime: '12:30', rentalQuantity: 3, durationHours: 2.5 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('rentals').safeParse({ ...base, startTime: '12:30', endTime: '10:00', rentalQuantity: 3 }).success, false);
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ ...base, availabilitySlotId: legacySlot, numberOfPeople: 2 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('videography').safeParse({ ...base, availabilitySlotId: legacySlot, durationHours: 2 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('rentals').safeParse({ ...base, availabilitySlotId: legacySlot, endTime: '12:30', rentalQuantity: 3 }).success, true);
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ serviceId: base.serviceId, availabilitySlotId: legacySlot, numberOfPeople: 2 }).success, false);
  assert.equal(isSharedServiceDateUnavailable(false), true);
  assert.equal(isSharedServiceDateUnavailable(true), false);
  assert.equal(isSharedServiceDateUnavailable(undefined), false);
  assert.equal(isSharedServiceDateUnavailable(null), false);
  assert.match(slotOptionalMigration, /ALTER COLUMN availability_slot_id DROP NOT NULL/);
  assert.match(slotOptionalMigration, /ALTER COLUMN availability_date_id DROP NOT NULL/);
  assert.match(bookingRepository, /throw AppError\.conflict\('The selected date is blocked for this service'\)/);
  assert.match(bookingRepository, /const bookingDate = input\.bookingDate;\s*const startTime = input\.startTime;/);
  assert.doesNotMatch(bookingRepository, /slot \? date\(slot\['availability_date'\]\)/);
  assert.match(bookingRepository, /input\.availabilitySlotId \? await client\.query/);
  assert.match(bookingRepository, /bookingDate < studioNow\.date/);
  assert.match(bookingRepository, /start_time < \$5::time AND end_time > \$4::time/);
  assert.match(availabilityService, /status: 'all'/);
});

test('shared submitted booking update accepts only each service creation contract fields', () => {
  const base = { serviceId: '9b1464a1-b842-4e04-874f-3919b7bc4e3e', bookingDate: '2026-12-20', startTime: '10:00' };
  assert.equal(updateSharedServiceBookingSchemaForType('makeup').safeParse({ numberOfPeople: 3 }).success, true);
  assert.equal(updateSharedServiceBookingSchemaForType('videography').safeParse({ durationHours: 2.5 }).success, true);
  assert.equal(updateSharedServiceBookingSchemaForType('rentals').safeParse({ endTime: '12:30', rentalQuantity: 3 }).success, true);
  assert.equal(updateSharedServiceBookingSchemaForType('makeup').safeParse({ ...base, total: 100 }).success, false);
  assert.equal(updateSharedServiceBookingSchemaForType('videography').safeParse({ notes: 'updated' }).success, true);
  assert.equal(updateSharedServiceBookingSchemaForType('rentals').safeParse({ startTime: '12:30', endTime: '09:00' }).success, false);
  assert.equal(updateSharedServiceBookingSchemaForType('makeup').safeParse({}).success, false);
});

test('shared booking create and update accept optional contact details for every service type', () => {
  const common = { serviceId: '9b1464a1-b842-4e04-874f-3919b7bc4e3e', bookingDate: '2026-12-20', startTime: '10:00' };
  const createBodies = {
    makeup: { ...common, numberOfPeople: 2 },
    videography: { ...common, durationHours: 2 },
    rentals: { ...common, endTime: '12:00', rentalQuantity: 1 },
  } as const;
  for (const type of ['makeup', 'videography', 'rentals'] as const) {
    const createSchema = createSharedServiceBookingSchemaForType(type);
    assert.equal(createSchema.safeParse(createBodies[type]).success, true, `${type} create accepts no contact fields`);
    const some = createSchema.safeParse({ ...createBodies[type], name: '  Ada Lovelace  ', email: ' ada@example.com ', phone: '', notes: null });
    assert.equal(some.success, true, `${type} create accepts some contact fields`);
    if (some.success) {
      assert.equal(some.data.name, 'Ada Lovelace');
      assert.equal(some.data.email, 'ada@example.com');
      assert.equal(some.data.phone, undefined);
      assert.equal(some.data.notes, null);
    }
    const all = createSchema.safeParse({ ...createBodies[type], name: 'Ada Lovelace', email: 'ada@example.com',
      phone: '+2348000000000', location: 'Lagos', specialRequests: null, notes: 'Please call on arrival' });
    assert.equal(all.success, true, `${type} create accepts all contact fields`);
    const patch = updateSharedServiceBookingSchemaForType(type).safeParse(type === 'rentals' ? { rentalQuantity: 2 } : type === 'makeup' ? { numberOfPeople: 3 } : { durationHours: 3 });
    assert.equal(patch.success, true, `${type} patch without contact fields remains valid`);
    if (patch.success) {
      assert.equal(Object.hasOwn(patch.data, 'name'), false);
      assert.equal(Object.hasOwn(patch.data, 'email'), false);
      assert.equal(Object.hasOwn(patch.data, 'phone'), false);
      assert.equal(Object.hasOwn(patch.data, 'location'), false);
      assert.equal(Object.hasOwn(patch.data, 'specialRequests'), false);
    }
  }
  assert.equal(createSharedServiceBookingSchemaForType('makeup').safeParse({ ...createBodies.makeup, email: 'not-an-email' }).success, false);
  assert.match(contactFieldsMigration, /contact_name VARCHAR\(255\) NULL/);
  assert.match(contactFieldsMigration, /contact_email VARCHAR\(255\) NULL/);
  assert.match(contactFieldsMigration, /contact_phone VARCHAR\(50\) NULL/);
  assert.match(contactFieldsMigration, /location TEXT NULL/);
  assert.match(contactFieldsMigration, /special_requests TEXT NULL/);
  assert.match(bookingRepository, /COALESCE\(b\.contact_name, customer\.full_name\) AS contact_name/);
  assert.match(bookingRepository, /COALESCE\(b\.contact_email, customer\.email\) AS contact_email/);
  assert.match(bookingRepository, /input\.name \?\? profile\.full_name/);
  assert.match(bookingRepository, /input\.email \?\? profile\.email/);
  assert.match(bookingRepository, /input\.name === undefined \? current\['contact_name'\] : input\.name/);
  assert.match(bookingRepository, /input\.specialRequests === undefined \? current\['special_requests'\] : input\.specialRequests/);
});

test('shared-service storage supports generated references and external Paystack access codes', () => {
  const generatedBookingReference = `ALEVA-SERVICE-${'a'.repeat(32)}`;
  const generatedPaymentReference = `ALEVA-SERVICE-PAY-${'a'.repeat(32)}`;
  assert.equal(generatedBookingReference.length, 46);
  assert.equal(generatedPaymentReference.length, 50);
  assert.match(bookingMigration, /booking_reference VARCHAR\(40\)/);
  assert.match(referenceLengthMigration, /ALTER COLUMN booking_reference TYPE VARCHAR\(64\)/);
  assert.match(referenceLengthMigration, /ALTER COLUMN access_code TYPE TEXT/);
  assert.match(bookingMigration, /payment_reference VARCHAR\(255\)/);
  assert.match(bookingMigration, /receipt_public_id VARCHAR\(255\)/);
});

test('shared-service validation errors include field paths and render missing fields as Required', () => {
  const missingRentalEndTime = createSharedServiceBookingSchemaForType('rentals').safeParse({
    serviceId: '9b1464a1-b842-4e04-874f-3919b7bc4e3e', bookingDate: '2026-12-20', startTime: '10:00', rentalQuantity: 1,
  });
  assert.equal(missingRentalEndTime.success, false);
  if (!missingRentalEndTime.success) {
    assert.equal(firstValidationIssueMessage(missingRentalEndTime.error.issues, 'Invalid request'), 'endTime: Required');
  }
  const badRentalTimes = createSharedServiceBookingSchemaForType('rentals').safeParse({
    serviceId: '9b1464a1-b842-4e04-874f-3919b7bc4e3e', bookingDate: '2026-12-20',
    startTime: '12:00', endTime: '10:00', rentalQuantity: 1,
  });
  assert.equal(badRentalTimes.success, false);
  if (!badRentalTimes.success) {
    assert.match(firstValidationIssueMessage(badRentalTimes.error.issues, 'Invalid request'), /^endTime: /);
  }
  assert.match(bookingRepository, /duration = minutesBetween\(startTime, endTime\) \/ 60; quantity = rentalQuantity/);
  assert.match(bookingRepository, /bookingTotal: Calculated amount exceeds the maximum supported value/);
});

test('shared submitted update route delegates to the customer repository update and preserves payment history', () => {
  assert.match(customerBookingRoutes, /router\.patch\('\/:type\/:id', updateMySharedBooking\)/);
  assert.match(bookingRepository, /export async function updateCustomerSharedServiceBooking\(type: SharedServiceType, bookingId: string, customerId: string/);
  assert.match(bookingRepository, /WHERE b\.id = \$1 AND b\.customer_id = \$2 AND b\.service_type = \$3 AND b\.is_test = false FOR UPDATE OF b/);
  assert.match(bookingRepository, /if \(current\['status'\] !== 'pending_review'\)/);
  assert.match(bookingRepository, /WHERE booking_id = \$1 AND payment_status = 'paid' FOR UPDATE/);
  assert.match(bookingRepository, /UPDATE service_bookings SET service_id = \$2[\s\S]*WHERE id = \$1/);
  assert.match(bookingRepository, /AND id <> \$6/);
  assert.doesNotMatch(bookingRepository.slice(bookingRepository.indexOf('export async function updateCustomerSharedServiceBooking'), bookingRepository.indexOf('export async function listCustomerSharedServiceBookings')), /INSERT INTO service_bookings/);
  assert.match(bookingRepository, /calculatePeakOverlappingRentalQuantity/);
  assert.match(bookingRepository, /money\(unitPrice \* quantity \* duration\)/);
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
  assert.match(paystackService, /completeSharedServicePaystackPayment\(reference, 'paid', tx\.amount \/ 100, feeAmount\)/);
  assert.match(paystackRouter, /service-bookings\/verify\/:reference/);
});

test('bank-transfer submissions use the deposit by default or the supplied amount', () => {
  const summary = calculateSharedServiceFinancialSummary(100_000, 20_000, []);
  assert.equal(resolveSharedServicePaymentAmount(undefined, true, summary), 20_000);
  assert.equal(resolveSharedServicePaymentAmount(undefined, false, summary), 100_000);
  assert.equal(resolveSharedServicePaymentAmount(35_000, true, summary), 35_000);
  assert.match(bookingRepository, /createAttempt\(client, type, bookingId, customerId, 'bank_transfer', input\.amount, 'pending_approval', input\)/);
  assert.match(bookingRepository, /CASE WHEN \$6::varchar\(20\) = 'pending_approval'/);
});
