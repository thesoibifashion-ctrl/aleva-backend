import { pool } from '../database/pool.js';
import { env } from '../config/env.js';
import { sendEmailWithReference } from '../utils/mailer.js';
import { buildStudioEmail, parseStudioNotificationType, type StudioNotificationPayload } from '../utils/studioEmails.js';

interface OutboxRow { id: string; recipient_email: string; notification_type: string; idempotency_key: string; payload: StudioNotificationPayload }

async function claimNotifications(limit = 20): Promise<OutboxRow[]> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const selected = await client.query(`SELECT o.id, o.recipient_email, o.notification_type, o.idempotency_key, o.payload
      FROM studio_notification_outbox o JOIN studio_bookings b ON b.id=o.booking_id AND b.is_test=false
      WHERE ((o.status IN ('pending', 'retrying') AND o.next_attempt_at <= now())
        OR (o.status = 'sending' AND o.locked_at < now() - interval '5 minutes'))
      ORDER BY o.created_at FOR UPDATE OF o SKIP LOCKED LIMIT $1`, [limit]);
    const rows = selected.rows as OutboxRow[];
    if (rows.length) await client.query(`UPDATE studio_notification_outbox SET status = 'sending', locked_at = now()
      WHERE id = ANY($1::uuid[])`, [rows.map((row) => row.id)]);
    await client.query('COMMIT');
    return rows;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

async function deliver(row: OutboxRow): Promise<void> {
  const type = parseStudioNotificationType(row.notification_type);
  if (!type) throw new Error(`Unsupported Studio notification type: ${row.notification_type}`);
  const message = buildStudioEmail(type, row.payload, env.notificationEmail);
  const providerReference = await sendEmailWithReference({ to: row.recipient_email, subject: message.subject,
    html: message.html, idempotencyKey: row.idempotency_key });
  await pool.query(`UPDATE studio_notification_outbox SET status = 'sent', provider_reference = $2,
    sent_at = now(), locked_at = NULL, last_error = NULL WHERE id = $1`, [row.id, providerReference]);
}

async function recordFailure(row: OutboxRow, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : 'Unknown mail delivery error';
  await pool.query(`UPDATE studio_notification_outbox SET retry_count = retry_count + 1,
    status = CASE WHEN retry_count + 1 >= 10 THEN 'failed' ELSE 'retrying' END,
    next_attempt_at = now() + make_interval(secs => LEAST(3600::double precision,
      (30 * power(2, LEAST(retry_count, 7)))::double precision)),
    last_error = $2, locked_at = NULL WHERE id = $1`, [row.id, message.slice(0, 2000)]);
}

export async function processStudioEmailOutbox(): Promise<void> {
  let rows: OutboxRow[];
  try { rows = await claimNotifications(); }
  catch (error) { console.error('[studio-notifications] Unable to claim outbox rows', error); return; }
  for (const row of rows) {
    try { await deliver(row); }
    catch (error) {
      console.error('[studio-notifications] Delivery failed', { notificationId: row.id, error });
      try { await recordFailure(row, error); }
      catch (recordError) { console.error('[studio-notifications] Unable to record delivery failure', { notificationId: row.id, error: recordError }); }
    }
  }
}

export async function retryStudioNotification(id: string): Promise<boolean> {
  const result = await pool.query(`UPDATE studio_notification_outbox SET status = 'pending', retry_count = 0,
    next_attempt_at = now(), last_error = NULL, locked_at = NULL
    WHERE id = $1 AND status = 'failed' AND EXISTS (SELECT 1 FROM studio_bookings b
      JOIN studio_notification_outbox o ON o.booking_id=b.id WHERE o.id=$1 AND b.is_test=false) RETURNING id`, [id]);
  return result.rowCount === 1;
}
