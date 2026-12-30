import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bookingCalendarAttendees,
  buildBookingCalendarEvent,
  type BookingCalendarType,
} from '../src/utils/booking-calendar-event.js';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const id = '12345678-1234-4234-8234-123456789abc';

test('calendar event details cover Studio, makeup, videography, and rentals in Lagos time', () => {
  const cases: Array<[BookingCalendarType, string]> = [
    ['studio', 'Photography / Studio'], ['makeup', 'Makeup'],
    ['videography', 'Videography'], ['rentals', 'Rentals'],
  ];
  for (const [bookingType, label] of cases) {
    const event = buildBookingCalendarEvent({
      id, bookingType, bookingReference: 'BK-123', customerName: 'Client Name',
      customerEmail: 'client@example.com', serviceName: `${label} service`, bookingDate: '2026-12-30',
      startTime: '09:30', endTime: '11:00', location: 'Lagos', notes: 'Booking note',
      specialRequests: 'Please call on arrival', items: [{ name: 'Premium package' }],
      numberOfPeople: 2, durationHours: bookingType === 'videography' ? 1.5 : null,
      rentalQuantity: bookingType === 'rentals' ? 3 : null,
      paymentStatus: 'partially paid', paymentSummary: 'NGN 5000.00 received',
    }, 'Africa/Lagos');
    assert.match(String(event['summary']), new RegExp(label));
    assert.match(String(event['description']), /BK-123/);
    assert.match(String(event['description']), /client@example\.com/);
    assert.match(String(event['description']), /Premium package/);
    assert.match(String(event['description']), /partially paid/);
    assert.deepEqual(event['start'], { dateTime: '2026-12-30T09:30:00+01:00', timeZone: 'Africa/Lagos' });
    assert.deepEqual(event['end'], { dateTime: '2026-12-30T11:00:00+01:00', timeZone: 'Africa/Lagos' });
  }
});

test('calendar attendees include valid admins and customer emails without requiring a customer email', () => {
  assert.deepEqual(bookingCalendarAttendees(['admin@example.com', 'client@example.com', 'ADMIN@example.com', 'bad']), [
    { email: 'admin@example.com' }, { email: 'client@example.com' },
  ]);
  assert.deepEqual(bookingCalendarAttendees(['admin@example.com', null]), [{ email: 'admin@example.com' }]);
});

test('confirmed payment paths enqueue the shared calendar outbox transactionally', () => {
  const studio = source('../src/repositories/studio-booking.repository.ts');
  const shared = source('../src/repositories/shared-service-booking.repository.ts');
  const rewards = source('../src/services/referral-rewards.service.ts');
  assert.match(studio, /export async function decideStudioBookingPayment[\s\S]*?enqueueStudioCalendarSync\(client, id, 'create'\)/);
  assert.match(studio, /export async function completeStudioPaystackPayment[\s\S]*?enqueueStudioCalendarSync\(client, payment\.booking_id, 'create'\)/);
  assert.match(shared, /export async function completeSharedServicePaystackPayment[\s\S]*?enqueueStudioCalendarSync\(client, payment\.booking_id, 'create',/);
  assert.match(shared, /export async function decideAdminSharedServicePayment[\s\S]*?enqueueStudioCalendarSync\(client, bookingId, 'create', type\)/);
  assert.match(rewards, /await enqueueStudioCalendarSync\([\s\S]*?bookingId,[\s\S]*?"create"/);
});

test('calendar outbox supports shared booking types while excluding test bookings in the worker', () => {
  const migration = source('../src/database/migrations/068_booking_calendar_shared_services.sql');
  const service = source('../src/services/studio-calendar.service.ts');
  assert.match(migration, /booking_type IN \('studio', 'makeup', 'videography', 'rentals'\)/);
  assert.match(service, /b\.is_test=false/);
  assert.match(service, /bookingCalendarAttendees/);
  assert.match(service, /recordCalendarFailure/);
});
