import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { pool } from '../database/pool.js';
import { studioCalendarDateTime } from '../utils/studioCalendarTime.js';

const organizerEmail = 'alevastudiosbykamdi@gmail.com';
const calendarScope = 'https://www.googleapis.com/auth/calendar.events';
const maxRetries = 10;
type CalendarOperation = 'create' | 'update' | 'cancel';
interface CalendarJob { booking_id: string; calendar_id: string; event_id: string; operation: CalendarOperation }

function encryptionKey(): Buffer {
  if (!env.googleCalendarTokenEncryptionKey) throw new Error('Studio Google Calendar token encryption is not configured');
  return Buffer.from(env.googleCalendarTokenEncryptionKey, 'base64');
}
function encrypt(value: string): string {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.');
}
function decrypt(value: string): string {
  const [ivText, tagText, bodyText] = value.split('.');
  if (!ivText || !tagText || !bodyText) throw new Error('Stored Studio Calendar credential is invalid');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(bodyText, 'base64url')), decipher.final()]).toString('utf8');
}

export function studioCalendarAuthorizationUrl(state: string): string {
  if (!env.googleCalendarOAuthRedirectUri || !env.googleCalendarTokenEncryptionKey) {
    throw new Error('Studio Calendar OAuth redirect URI or token encryption key is not configured');
  }
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: env.googleCalendarOAuthRedirectUri,
    response_type: 'code',
    scope: `openid email ${calendarScope}`,
    state,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  }).toString();
  return url.toString();
}

export async function persistStudioCalendarOAuthState(state: string): Promise<void> {
  const stateHash = createHash('sha256').update(state).digest('hex');
  await pool.query(`DELETE FROM studio_google_calendar_oauth_states WHERE expires_at < now()`);
  await pool.query(`INSERT INTO studio_google_calendar_oauth_states (state_hash, expires_at)
    VALUES ($1, now() + interval '10 minutes')`, [stateHash]);
}

export async function consumeStudioCalendarOAuthState(state: string): Promise<boolean> {
  const stateHash = createHash('sha256').update(state).digest('hex');
  const result = await pool.query(`DELETE FROM studio_google_calendar_oauth_states
    WHERE state_hash = $1 AND expires_at > now() RETURNING state_hash`, [stateHash]);
  return result.rowCount === 1;
}

export async function completeStudioCalendarAuthorization(code: string): Promise<void> {
  if (!env.googleCalendarOAuthRedirectUri || !env.googleCalendarTokenEncryptionKey) {
    throw new Error('Studio Calendar OAuth is not configured');
  }
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.googleClientId, client_secret: env.googleClientSecret,
      redirect_uri: env.googleCalendarOAuthRedirectUri, grant_type: 'authorization_code' }),
  });
  if (!tokenResponse.ok) throw new Error('Google Calendar authorization code could not be exchanged');
  const token = await tokenResponse.json() as { access_token?: string; refresh_token?: string; scope?: string };
  if (!token.access_token || !token.refresh_token) throw new Error('Google did not return a refresh token; restart authorization and grant offline access');
  if (!token.scope?.split(/\s+/).includes(calendarScope)) throw new Error('Google Calendar event permission was not granted');
  const userResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { authorization: `Bearer ${token.access_token}` },
  });
  if (!userResponse.ok) throw new Error('Google Calendar account identity could not be verified');
  const user = await userResponse.json() as { email?: string; email_verified?: boolean };
  if (user.email?.toLowerCase() !== organizerEmail || user.email_verified !== true) {
    throw new Error(`Authorize the dedicated Aleva account ${organizerEmail}`);
  }
  await pool.query(`INSERT INTO studio_google_calendar_credentials (singleton, account_email, encrypted_refresh_token)
    VALUES (true, $1, $2) ON CONFLICT (singleton) DO UPDATE SET
      account_email = EXCLUDED.account_email, encrypted_refresh_token = EXCLUDED.encrypted_refresh_token`,
  [organizerEmail, encrypt(token.refresh_token)]);
}

export async function getStudioCalendarAuthorizationStatus(): Promise<{ configured: boolean; authorized: boolean; accountEmail: string | null }> {
  const configured = Boolean(env.googleCalendarOAuthRedirectUri && env.googleCalendarTokenEncryptionKey);
  if (!configured) return { configured, authorized: false, accountEmail: null };
  const result = await pool.query('SELECT account_email FROM studio_google_calendar_credentials WHERE singleton = true');
  return { configured, authorized: result.rows.length > 0, accountEmail: (result.rows[0] as { account_email: string } | undefined)?.account_email ?? null };
}

async function calendarAccessToken(): Promise<string> {
  const stored = await pool.query('SELECT encrypted_refresh_token FROM studio_google_calendar_credentials WHERE singleton = true');
  const encrypted = (stored.rows[0] as { encrypted_refresh_token: string } | undefined)?.encrypted_refresh_token;
  if (!encrypted) throw new Error('Aleva Studio Google Calendar has not been authorized');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.googleClientId, client_secret: env.googleClientSecret,
      refresh_token: decrypt(encrypted), grant_type: 'refresh_token' }),
  });
  if (!response.ok) throw new Error('Google Calendar access token refresh failed');
  const token = await response.json() as { access_token?: string };
  if (!token.access_token) throw new Error('Google Calendar access token was not returned');
  return token.access_token;
}

async function eventDetails(bookingId: string): Promise<{ body: Record<string, unknown>; attendees: Array<{ email: string }> }> {
  const result = await pool.query(`SELECT b.id, b.booking_date::text AS booking_date,
      to_char(b.booked_start_time, 'HH24:MI') AS start_time, to_char(b.booked_end_time, 'HH24:MI') AS end_time,
      b.preferred_location, b.number_of_people, b.special_requests, b.additional_notes,
      p.full_name AS customer_name, s.name AS service_name
    FROM studio_bookings b JOIN profiles p ON p.id = b.customer_id
    LEFT JOIN studio_services s ON s.id = b.service_id WHERE b.id = $1 AND b.is_test = false AND b.submitted_at IS NOT NULL`, [bookingId]);
  const booking = result.rows[0] as Record<string, unknown> | undefined;
  if (!booking) throw new Error('Submitted Studio booking was not found for Calendar synchronization');
  const admins = await pool.query(`SELECT email FROM profiles WHERE is_active = true
    AND role IN ('admin', 'super_admin') AND email IS NOT NULL AND btrim(email) <> '' ORDER BY email`);
  const reference = `ST-${String(booking['id']).replaceAll('-', '').slice(0, 10).toUpperCase()}`;
  const description = [
    `Customer: ${booking['customer_name']}`,
    `Booking reference: ${reference}`,
    `Service: ${booking['service_name'] ?? 'Studio session'}`,
    `People: ${booking['number_of_people'] ?? '—'}`,
    `Preferred location: ${booking['preferred_location'] ?? '—'}`,
    booking['special_requests'] ? `Special requests: ${booking['special_requests']}` : '',
    booking['additional_notes'] ? `Additional notes: ${booking['additional_notes']}` : '',
  ].filter(Boolean).join('\n');
  return {
    body: {
      id: `aleva${String(booking['id']).replaceAll('-', '').toLowerCase()}`,
      summary: `Aleva Studio Photoshoot — ${booking['customer_name']} — ${reference}`,
      description,
      location: typeof booking['preferred_location'] === 'string' ? booking['preferred_location'] : undefined,
      start: { dateTime: studioCalendarDateTime(String(booking['booking_date']).slice(0, 10), String(booking['start_time']), env.studioTimeZone), timeZone: env.studioTimeZone },
      end: { dateTime: studioCalendarDateTime(String(booking['booking_date']).slice(0, 10), String(booking['end_time']), env.studioTimeZone), timeZone: env.studioTimeZone },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 1440 }, { method: 'popup', minutes: 120 }] },
    },
    attendees: (admins.rows as { email: string }[]).map((row) => ({ email: row.email })),
  };
}

async function googleRequest(url: string, method: string, token: string, body?: Record<string, unknown>): Promise<Response> {
  return fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}

async function syncJob(job: CalendarJob): Promise<void> {
  const token = await calendarAccessToken();
  const eventUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(job.calendar_id)}/events/${encodeURIComponent(job.event_id)}?sendUpdates=all`;
  if (job.operation === 'cancel') {
    const removed = await googleRequest(eventUrl, 'DELETE', token, undefined);
    if (!removed.ok && removed.status !== 404 && removed.status !== 410) throw new Error(`Google Calendar event cancellation failed (${removed.status})`);
    await pool.query(`UPDATE studio_booking_calendar_sync SET status = 'cancelled', last_error = NULL,
      last_synced_at = now(), locked_at = NULL WHERE booking_id = $1`, [job.booking_id]);
    return;
  }
  const details = await eventDetails(job.booking_id);
  if (job.operation === 'update') {
    const updateBody = { ...details.body };
    delete updateBody['id'];
    delete updateBody['reminders'];
    const response = await googleRequest(eventUrl, 'PATCH', token, updateBody);
    if (response.status === 404) {
      const created = await googleRequest(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(job.calendar_id)}/events?sendUpdates=all`,
        'POST', token, { ...details.body, attendees: details.attendees });
      if (!created.ok) throw new Error(`Google Calendar event recreation failed (${created.status})`);
    } else if (!response.ok) throw new Error(`Google Calendar event update failed (${response.status})`);
  } else {
    const created = await googleRequest(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(job.calendar_id)}/events?sendUpdates=all`,
      'POST', token, { ...details.body, attendees: details.attendees });
    if (created.status === 409) {
      const updateBody = { ...details.body };
      delete updateBody['id'];
      delete updateBody['reminders'];
      const updated = await googleRequest(eventUrl, 'PATCH', token, updateBody);
      if (!updated.ok) throw new Error(`Existing Google Calendar event could not be synchronized (${updated.status})`);
    } else if (!created.ok) throw new Error(`Google Calendar event creation failed (${created.status})`);
  }
  await pool.query(`UPDATE studio_booking_calendar_sync SET status = 'synced', last_error = NULL,
    last_synced_at = now(), locked_at = NULL WHERE booking_id = $1`, [job.booking_id]);
}

async function claimCalendarJobs(limit = 10): Promise<CalendarJob[]> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`SELECT cs.booking_id, cs.calendar_id, cs.event_id, cs.operation
      FROM studio_booking_calendar_sync cs JOIN studio_bookings b ON b.id=cs.booking_id AND b.is_test=false
      WHERE ((cs.status IN ('pending', 'retrying') AND cs.next_attempt_at <= now())
        OR (cs.status = 'syncing' AND cs.locked_at < now() - interval '5 minutes'))
      ORDER BY cs.created_at FOR UPDATE OF cs SKIP LOCKED LIMIT $1`, [limit]);
    const jobs = result.rows as CalendarJob[];
    if (jobs.length) await client.query(`UPDATE studio_booking_calendar_sync SET status = 'syncing', locked_at = now()
      WHERE booking_id = ANY($1::uuid[])`, [jobs.map((job) => job.booking_id)]);
    await client.query('COMMIT'); return jobs;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

async function recordCalendarFailure(job: CalendarJob, error: unknown): Promise<void> {
  const message = (error instanceof Error ? error.message : 'Unknown Calendar synchronization error').slice(0, 2000);
  await pool.query(`UPDATE studio_booking_calendar_sync SET retry_count = retry_count + 1,
    status = CASE WHEN retry_count + 1 >= $2 THEN 'failed' ELSE 'retrying' END,
    next_attempt_at = now() + make_interval(secs => LEAST(3600::double precision,
      (30 * power(2, LEAST(retry_count, 7)))::double precision)),
    last_error = $3, locked_at = NULL WHERE booking_id = $1`, [job.booking_id, maxRetries, message]);
}

export async function processStudioCalendarOutbox(): Promise<void> {
  let jobs: CalendarJob[];
  try { jobs = await claimCalendarJobs(); }
  catch (error) { console.error('[studio-calendar] Unable to claim sync jobs', error); return; }
  for (const job of jobs) {
    try { await syncJob(job); }
    catch (error) {
      console.error('[studio-calendar] Event synchronization failed', { bookingId: job.booking_id, error });
      try { await recordCalendarFailure(job, error); }
      catch (recordError) { console.error('[studio-calendar] Unable to record sync error', { bookingId: job.booking_id, error: recordError }); }
    }
  }
}

export async function retryStudioCalendarSync(bookingId: string): Promise<boolean> {
  const result = await pool.query(`UPDATE studio_booking_calendar_sync SET status = 'pending', retry_count = 0,
    next_attempt_at = now(), last_error = NULL, locked_at = NULL WHERE booking_id = $1 AND status = 'failed'
    AND EXISTS (SELECT 1 FROM studio_bookings b WHERE b.id=studio_booking_calendar_sync.booking_id AND b.is_test=false) RETURNING booking_id`, [bookingId]);
  return result.rowCount === 1;
}

