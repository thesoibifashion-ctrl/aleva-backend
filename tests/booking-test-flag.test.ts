import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createDirectStudioBookingSchema } from '../src/validators/studio-booking.validator.ts';
import { createSharedServiceBookingSchemaForType } from '../src/validators/shared-service.validator.ts';

const migration = await readFile(new URL('../src/database/migrations/060_booking_test_flag.sql', import.meta.url), 'utf8');
const studioRepository = await readFile(new URL('../src/repositories/studio-booking.repository.ts', import.meta.url), 'utf8');
const sharedRepository = await readFile(new URL('../src/repositories/shared-service-booking.repository.ts', import.meta.url), 'utf8');

test('booking migration adds false non-null defaults and marks every existing row without deleting', () => {
  assert.match(migration, /studio_bookings[\s\S]*ADD COLUMN is_test BOOLEAN NOT NULL DEFAULT false/);
  assert.match(migration, /service_bookings[\s\S]*ADD COLUMN is_test BOOLEAN NOT NULL DEFAULT false/);
  assert.match(migration, /UPDATE studio_bookings SET is_test = true/);
  assert.match(migration, /UPDATE service_bookings SET is_test = true/);
  assert.doesNotMatch(migration, /DELETE\s+FROM/i);
});

test('photography creation accepts omitted and explicit boolean flags', () => {
  const base = { serviceId: '00000000-0000-4000-8000-000000000001', inspirationIds: [], moodIds: [], makeupServiceIds: [], bookingDate: '2027-01-01', bookedStartTime: '10:00', preferredLocation: 'Studio', numberOfPeople: 1 };
  assert.equal(createDirectStudioBookingSchema.safeParse(base).success, true);
  assert.equal(createDirectStudioBookingSchema.safeParse({ ...base, isTest: true }).success, true);
  assert.equal(createDirectStudioBookingSchema.safeParse({ ...base, isTest: false }).success, true);
  assert.match(studioRepository, /input\.isTest \?\? false/);
  assert.match(studioRepository, /isTest: Boolean\(row\['is_test'\]\)/);
});

test('shared-service creation accepts omitted and explicit boolean flags and persists the value', () => {
  const base = { serviceId: '00000000-0000-4000-8000-000000000001', bookingDate: '2027-01-01', startTime: '10:00', numberOfPeople: 1 };
  const schema = createSharedServiceBookingSchemaForType('makeup');
  assert.equal(schema.safeParse(base).success, true);
  assert.equal(schema.safeParse({ ...base, isTest: true }).success, true);
  assert.equal(schema.safeParse({ ...base, isTest: false }).success, true);
  assert.match(sharedRepository, /input\.isTest \?\? false/);
  assert.match(sharedRepository, /isTest: Boolean\(row\['is_test'\]\)/);
});

test('normal booking lists and booking capacity queries exclude test rows', () => {
  assert.match(studioRepository, /if \(!filters\.includeTest\) clauses\.push\('b\.is_test = false'\)/);
  assert.match(sharedRepository, /includeTest \? '' : 'AND is_test = false'/);
  assert.match(sharedRepository, /WHERE is_test = false AND service_id = \$1/g);
});
