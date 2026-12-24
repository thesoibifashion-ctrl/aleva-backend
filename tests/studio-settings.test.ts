import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  photographyDepositPercentageSchema, studioHourlyCapacitySchema, studioOperatingHoursSchema,
} from '../src/validators/studio-settings.validator.ts';
import {
  DEFAULT_STUDIO_OPERATING_HOURS, getStudioHourlyWindows, isStudioBookingWithinHours,
} from '../src/utils/studio-operating-hours.ts';

const settingsController = await readFile(new URL('../src/controllers/settings.controller.ts', import.meta.url), 'utf8');
const settingsRoutes = await readFile(new URL('../src/routes/admin-settings.routes.ts', import.meta.url), 'utf8');
const bookingRepository = await readFile(new URL('../src/repositories/studio-booking.repository.ts', import.meta.url), 'utf8');
const availabilityRepository = await readFile(new URL('../src/repositories/studio-availability.repository.ts', import.meta.url), 'utf8');
const migration = await readFile(new URL('../src/database/migrations/063_studio_schedule_settings.sql', import.meta.url), 'utf8');

test('photography deposit percentage accepts only finite values greater than zero through 100', () => {
  assert.equal(photographyDepositPercentageSchema.parse('20'), 20);
  assert.equal(photographyDepositPercentageSchema.parse('0.5'), 0.5);
  for (const invalid of ['0', '-1', '100.01', 'NaN', 'Infinity', 'abc', '']) {
    assert.equal(photographyDepositPercentageSchema.safeParse(invalid).success, false, invalid);
  }
  assert.match(settingsController, /key === 'photography_deposit_percentage'/);
});

test('default weekly hours retain weekdays and Saturday at 09:00 and Sunday at 13:00', () => {
  assert.deepEqual(DEFAULT_STUDIO_OPERATING_HOURS.monday, { isOpen: true, openingTime: '09:00', closingTime: '19:00' });
  assert.deepEqual(DEFAULT_STUDIO_OPERATING_HOURS.saturday, DEFAULT_STUDIO_OPERATING_HOURS.monday);
  assert.deepEqual(DEFAULT_STUDIO_OPERATING_HOURS.sunday, { isOpen: true, openingTime: '13:00', closingTime: '19:00' });
  assert.match(migration, /'studio_hourly_capacity', '4'/);
});

test('hours validate strict HH:mm values and require closing after opening', () => {
  const schedule = structuredClone(DEFAULT_STUDIO_OPERATING_HOURS);
  schedule.tuesday = { isOpen: true, openingTime: '10:30', closingTime: '18:00' };
  assert.equal(studioOperatingHoursSchema.safeParse(schedule).success, true);
  schedule.tuesday = { isOpen: false, openingTime: '10:30', closingTime: '18:00' };
  assert.equal(studioOperatingHoursSchema.safeParse(schedule).success, true);
  schedule.tuesday = { isOpen: true, openingTime: '19:00', closingTime: '19:00' };
  assert.equal(studioOperatingHoursSchema.safeParse(schedule).success, false);
  schedule.tuesday = { isOpen: true, openingTime: '9am', closingTime: '19:00' };
  assert.equal(studioOperatingHoursSchema.safeParse(schedule).success, false);
  assert.equal(studioHourlyCapacitySchema.safeParse(4).success, true);
  for (const capacity of [0, -1, 1.5, '4']) assert.equal(studioHourlyCapacitySchema.safeParse(capacity).success, false);
});

test('public windows and booking checks use the same weekday schedule including closed days', () => {
  const schedule = structuredClone(DEFAULT_STUDIO_OPERATING_HOURS);
  schedule.tuesday = { isOpen: true, openingTime: '10:00', closingTime: '12:00' };
  schedule.wednesday = { isOpen: false, openingTime: '09:00', closingTime: '19:00' };
  assert.deepEqual(getStudioHourlyWindows(schedule, '2024-01-02').map(({ startTime, endTime }) => [startTime, endTime]), [
    ['10:00', '11:00'], ['11:00', '12:00'],
  ]);
  assert.equal(isStudioBookingWithinHours(schedule, '2024-01-02', '10:00', 120), true);
  assert.equal(isStudioBookingWithinHours(schedule, '2024-01-02', '11:00', 120), false);
  assert.deepEqual(getStudioHourlyWindows(schedule, '2024-01-03'), []);
  assert.equal(isStudioBookingWithinHours(schedule, '2024-01-03', '10:00', 60), false);
  assert.equal(isStudioBookingWithinHours(DEFAULT_STUDIO_OPERATING_HOURS, '2024-01-07', '13:00', 60), true);
});

test('admin settings routes and both Studio flows read persisted schedule and capacity', () => {
  assert.match(settingsRoutes, /router\.get\('\/studio-operating-hours'/);
  assert.match(settingsRoutes, /router\.patch\('\/studio-operating-hours'/);
  assert.match(settingsRoutes, /router\.get\('\/studio-hourly-capacity'/);
  assert.match(settingsRoutes, /router\.patch\('\/studio-hourly-capacity'/);
  assert.match(availabilityRepository, /getStudioScheduleSettings\(\)/);
  assert.match(availabilityRepository, /hourlyCapacity - bookedCount/);
  assert.match(bookingRepository, /isStudioBookingWithinHours\(/);
  assert.match(bookingRepository, /bookedCount >= studioSettings\.hourlyCapacity/);
});
