import type { PoolClient } from 'pg';
import { createHash } from 'node:crypto';
import { env } from '../config/env.js';

export type StudioNotificationType =
  | 'booking_submitted' | 'booking_cancelled' | 'payment_receipt_submitted' | 'payment_approved'
  | 'payment_rejected' | 'booking_rescheduled' | 'gallery_available'
  | 'photo_selections_submitted' | 'edited_photos_ready';

async function bookingNotificationSnapshot(client: PoolClient, bookingId: string): Promise<Record<string, unknown> | null> {
  const result = await client.query(`SELECT b.id,
      'ST-' || upper(left(replace(b.id::text, '-', ''), 10)) AS booking_reference,
      b.booking_date::text AS booking_date,
      to_char(b.booked_start_time, 'HH24:MI') AS start_time, to_char(b.booked_end_time, 'HH24:MI') AS end_time,
      b.preferred_location, b.number_of_people, b.special_requests, b.additional_notes, b.booking_total, b.is_test,
      p.full_name AS customer_name, p.email AS customer_email, p.phone AS customer_phone,
      s.name AS service_name
    FROM studio_bookings b JOIN profiles p ON p.id = b.customer_id
    LEFT JOIN studio_services s ON s.id = b.service_id WHERE b.id = $1 AND b.is_test = false`, [bookingId]);
  return result.rows[0] as Record<string, unknown> | undefined ?? null;
}

export async function enqueueStudioNotification(
  client: PoolClient,
  bookingId: string,
  type: StudioNotificationType,
  idempotencySuffix: string,
  context: Record<string, unknown> = {},
  recipients: 'customer' | 'customer_and_admins' | 'admins' = 'customer',
): Promise<void> {
  const snapshot = await bookingNotificationSnapshot(client, bookingId);
  if (!snapshot) return;
  const payload = { ...snapshot, ...context };
  const emails = new Map<string, { email: string; audience: 'customer' | 'admin' }>();
  if (recipients !== 'admins' && typeof snapshot['customer_email'] === 'string') {
    const email = snapshot['customer_email'];
    emails.set(`${email.toLowerCase()}:customer`, { email, audience: 'customer' });
  }
  if (recipients !== 'customer') {
    const admins = await client.query(`SELECT email FROM profiles
      WHERE is_active = true AND role IN ('admin', 'super_admin') AND email IS NOT NULL AND btrim(email) <> ''`);
    for (const row of admins.rows as { email: string }[]) {
      emails.set(`${row.email.toLowerCase()}:admin`, { email: row.email, audience: 'admin' });
    }
  }
  for (const { email, audience } of emails.values()) {
    const idempotencyKey = `studio-${createHash('sha256').update(`${type}:${bookingId}:${idempotencySuffix}:${email.toLowerCase()}:${audience}`).digest('hex')}`;
    await client.query(`INSERT INTO studio_notification_outbox
      (booking_id, notification_type, recipient_email, idempotency_key, payload)
      VALUES ($1, $2, $3, $4, $5::jsonb) ON CONFLICT (idempotency_key) DO NOTHING`,
    [bookingId, type, email, idempotencyKey, JSON.stringify({ ...payload, audience })]);
  }
}

export async function enqueueStudioCalendarSync(
  client: PoolClient,
  bookingId: string,
  operation: 'create' | 'update' | 'cancel',
): Promise<void> {
  const booking = await client.query('SELECT is_test FROM studio_bookings WHERE id = $1', [bookingId]);
  if ((booking.rows[0] as { is_test?: boolean } | undefined)?.is_test) return;
  const eventId = `aleva${bookingId.replaceAll('-', '').toLowerCase()}`;
  if (operation === 'create') {
    await client.query(`INSERT INTO studio_booking_calendar_sync (booking_id, calendar_id, event_id, operation, status)
      VALUES ($1, $3, $2, 'create', 'pending') ON CONFLICT (booking_id) DO NOTHING`, [bookingId, eventId, env.studioGoogleCalendarId]);
    return;
  }
  await client.query(`UPDATE studio_booking_calendar_sync SET operation = $2, status = 'pending',
    next_attempt_at = now(), last_error = NULL WHERE booking_id = $1 AND status <> 'cancelled'`, [bookingId, operation]);
}
