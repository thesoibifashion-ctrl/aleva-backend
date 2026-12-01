import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { getStudioDateAndTime } from '../utils/studioTime.js';
import { countBookingsOverlappingHour, findAvailabilityBlock, lockAvailabilityDate } from './studio-availability.repository.js';
import type {
  AdminStudioBookingFilters, StudioBooking, SubmittedStudioBookingStatus,
  UpdateStudioBookingDraftInput,
} from '../types/studio-booking.types.js';

const bookingSelect = `SELECT b.id, b.status, b.submitted_at, b.customer_id,
  b.service_id, b.availability_date_id, b.availability_slot_id, b.booking_date,
  b.booked_start_time, b.booked_end_time, b.preferred_location,
  b.number_of_people, b.special_requests, b.additional_notes, b.created_at, b.updated_at,
  p.full_name AS customer_full_name, p.email AS customer_email, p.phone AS customer_phone,
  s.id AS detail_service_id, s.name AS service_name, s.slug AS service_slug,
  s.description AS service_description, s.tagline AS service_tagline,
  s.starting_price AS service_starting_price, s.duration_minutes AS service_duration_minutes,
  s.estimated_photo_count AS service_estimated_photo_count, s.cover_image_url AS service_cover_image_url,
  ad.id AS detail_date_id, COALESCE(b.booking_date, ad.availability_date) AS schedule_date,
  sl.id AS detail_slot_id,
  to_char(COALESCE(b.booked_start_time, sl.start_time), 'HH24:MI') AS slot_start_time,
  to_char(COALESCE(b.booked_end_time, sl.end_time), 'HH24:MI') AS slot_end_time,
  COALESCE((SELECT json_agg(json_build_object(
    'id', i.id, 'title', i.title, 'imageUrl', i.image_url, 'kind', i.kind,
    'configuredPrice', i.price, 'makeupPriceSnapshot', bi.makeup_price_snapshot
  ) ORDER BY i.title)
    FROM studio_booking_inspirations bi JOIN studio_inspirations i ON i.id = bi.inspiration_id
    WHERE bi.booking_id = b.id), '[]'::json) AS inspirations
  FROM studio_bookings b
  JOIN profiles p ON p.id = b.customer_id
  LEFT JOIN studio_services s ON s.id = b.service_id
  LEFT JOIN studio_availability_dates ad ON ad.id = b.availability_date_id
  LEFT JOIN studio_availability_slots sl ON sl.id = b.availability_slot_id
    AND sl.availability_date_id = b.availability_date_id`;

function dateString(value: unknown): string { return String(value).slice(0, 10); }
function dateTime(value: unknown): string | null { return value ? new Date(value as string | Date).toISOString() : null; }
function nullableNumber(value: unknown): number | null { return value === null || value === undefined ? null : Number(value); }
function mapBooking(row: Record<string, unknown>): StudioBooking {
  const hasDate = row['detail_date_id'] !== null && row['detail_date_id'] !== undefined;
  const hasSlot = row['detail_slot_id'] !== null && row['detail_slot_id'] !== undefined;
  const hasBookingDate = row['booking_date'] !== null && row['booking_date'] !== undefined;
  const inspirationRows = (row['inspirations'] as Record<string, unknown>[] | null) ?? [];
  return {
    id: row['id'] as string,
    status: row['status'] as StudioBooking['status'],
    submittedAt: dateTime(row['submitted_at']),
    customer: {
      id: row['customer_id'] as string,
      fullName: row['customer_full_name'] as string,
      email: row['customer_email'] as string,
      phone: (row['customer_phone'] as string | null) ?? null,
    },
    service: row['detail_service_id'] ? {
      id: row['detail_service_id'] as string,
      name: row['service_name'] as string,
      slug: row['service_slug'] as string,
      description: (row['service_description'] as string | null) ?? null,
      tagline: (row['service_tagline'] as string | null) ?? null,
      startingPrice: nullableNumber(row['service_starting_price']),
      durationMinutes: nullableNumber(row['service_duration_minutes']),
      estimatedPhotoCount: nullableNumber(row['service_estimated_photo_count']),
      coverImageUrl: (row['service_cover_image_url'] as string | null) ?? null,
    } : null,
    schedule: hasDate || hasSlot || hasBookingDate ? {
      dateId: hasDate ? row['detail_date_id'] as string : null,
      date: hasBookingDate || hasDate ? dateString(row['schedule_date']) : null,
      slotId: hasSlot ? row['detail_slot_id'] as string : null,
      startTime: row['booked_start_time'] ? String(row['slot_start_time']) : hasSlot ? String(row['slot_start_time']) : null,
      endTime: row['booked_end_time'] ? String(row['slot_end_time']) : hasSlot ? String(row['slot_end_time']) : null,
    } : null,
    preferredLocation: (row['preferred_location'] as string | null) ?? null,
    numberOfPeople: nullableNumber(row['number_of_people']),
    specialRequests: (row['special_requests'] as string | null) ?? null,
    additionalNotes: (row['additional_notes'] as string | null) ?? null,
    inspirations: inspirationRows.map((inspiration) => ({
      id: inspiration['id'] as string,
      title: inspiration['title'] as string,
      imageUrl: inspiration['imageUrl'] as string,
      kind: inspiration['kind'] as 'photo_inspiration' | 'makeup_look',
      configuredPrice: nullableNumber(inspiration['configuredPrice']),
      makeupPriceSnapshot: nullableNumber(inspiration['makeupPriceSnapshot']),
    })),
    createdAt: new Date(row['created_at'] as string | Date).toISOString(),
    updatedAt: new Date(row['updated_at'] as string | Date).toISOString(),
  };
}
async function loadBooking(client: PoolClient | typeof pool, id: string, customerId: string, submittedOnly = false): Promise<StudioBooking | null> {
  const result = await client.query(`${bookingSelect}
    WHERE b.id = $1 AND b.customer_id = $2 ${submittedOnly ? "AND b.submitted_at IS NOT NULL" : "AND b.status = 'draft'"}`,
  [id, customerId]);
  return result.rows[0] ? mapBooking(result.rows[0] as Record<string, unknown>) : null;
}
async function syncDraftInspirations(client: PoolClient, bookingId: string, ids: string[]): Promise<void> {
  await client.query('DELETE FROM studio_booking_inspirations WHERE booking_id = $1', [bookingId]);
  const uniqueIds = [...new Set(ids)];
  for (const inspirationId of uniqueIds) {
    await client.query('INSERT INTO studio_booking_inspirations (booking_id, inspiration_id) VALUES ($1, $2)', [bookingId, inspirationId]);
  }
}

export async function createStudioBookingDraft(customerId: string): Promise<StudioBooking> {
  const result = await pool.query("INSERT INTO studio_bookings (customer_id, status) VALUES ($1, 'draft') RETURNING id", [customerId]);
  const booking = await loadBooking(pool, (result.rows[0] as { id: string }).id, customerId);
  if (!booking) throw new Error('Created Studio booking draft was not found');
  return booking;
}
export async function listStudioBookingDrafts(customerId: string): Promise<StudioBooking[]> {
  const result = await pool.query("SELECT id FROM studio_bookings WHERE customer_id = $1 AND status = 'draft' ORDER BY updated_at DESC", [customerId]);
  const bookings = await Promise.all((result.rows as { id: string }[]).map((row) => loadBooking(pool, row.id, customerId)));
  return bookings.filter((booking): booking is StudioBooking => booking !== null);
}
export async function findStudioBookingDraft(id: string, customerId: string): Promise<StudioBooking | null> {
  return loadBooking(pool, id, customerId);
}
export async function findSubmittedStudioBooking(id: string, customerId: string): Promise<StudioBooking | null> {
  return loadBooking(pool, id, customerId, true);
}
export async function listCustomerSubmittedStudioBookings(customerId: string): Promise<StudioBooking[]> {
  const result = await pool.query(`SELECT id FROM studio_bookings
    WHERE customer_id = $1 AND submitted_at IS NOT NULL
    ORDER BY booking_date DESC, booked_start_time ASC, submitted_at DESC`, [customerId]);
  const ids = (result.rows as { id: string }[]).map((row) => row.id);
  if (!ids.length) return [];
  const bookings = await pool.query(`${bookingSelect} WHERE b.id = ANY($1::uuid[]) AND b.customer_id = $2 AND b.submitted_at IS NOT NULL
    ORDER BY array_position($1::uuid[], b.id)`, [ids, customerId]);
  return (bookings.rows as Record<string, unknown>[]).map(mapBooking);
}
export async function findSubmittedStudioBookingAdmin(id: string): Promise<StudioBooking | null> {
  const result = await pool.query(`${bookingSelect} WHERE b.id = $1 AND b.submitted_at IS NOT NULL`, [id]);
  return result.rows[0] ? mapBooking(result.rows[0] as Record<string, unknown>) : null;
}
export async function listSubmittedStudioBookingsAdmin(filters: AdminStudioBookingFilters): Promise<StudioBooking[]> {
  const clauses = ['b.submitted_at IS NOT NULL'];
  const values: unknown[] = [];
  const add = (clause: string, value: unknown) => { values.push(value); clauses.push(clause.replace('?', `$${values.length}`)); };
  if (filters.status) add('b.status = ?', filters.status);
  if (filters.serviceId) add('b.service_id = ?', filters.serviceId);
  if (filters.date) add('b.booking_date = ?::date', filters.date);
  if (filters.from) add('b.booking_date >= ?::date', filters.from);
  if (filters.to) add('b.booking_date <= ?::date', filters.to);
  if (filters.q) {
    values.push(`%${filters.q}%`);
    const parameter = `$${values.length}`;
    clauses.push(`(b.id::text ILIKE ${parameter} OR p.full_name ILIKE ${parameter} OR p.email ILIKE ${parameter})`);
  }
  const result = await pool.query(`SELECT b.id FROM studio_bookings b
    JOIN profiles p ON p.id = b.customer_id
    WHERE ${clauses.join(' AND ')}
    ORDER BY b.booking_date DESC, b.booked_start_time ASC, b.submitted_at DESC`, values);
  const ids = (result.rows as { id: string }[]).map((row) => row.id);
  if (!ids.length) return [];
  const bookings = await pool.query(`${bookingSelect} WHERE b.id = ANY($1::uuid[]) AND b.submitted_at IS NOT NULL
    ORDER BY array_position($1::uuid[], b.id)`, [ids]);
  return (bookings.rows as Record<string, unknown>[]).map(mapBooking);
}
export async function updateSubmittedStudioBookingStatus(id: string, status: SubmittedStudioBookingStatus): Promise<StudioBooking | null> {
  const result = await pool.query(`UPDATE studio_bookings SET status = $2
    WHERE id = $1 AND submitted_at IS NOT NULL RETURNING id`, [id, status]);
  return result.rows[0] ? findSubmittedStudioBookingAdmin(id) : null;
}
export async function updateStudioBookingDraft(id: string, customerId: string, input: UpdateStudioBookingDraftInput): Promise<StudioBooking | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const currentResult = await client.query("SELECT service_id, availability_date_id FROM studio_bookings WHERE id = $1 AND customer_id = $2 AND status = 'draft' FOR UPDATE", [id, customerId]);
    if (!currentResult.rows[0]) { await client.query('ROLLBACK'); return null; }
    const previousServiceId = (currentResult.rows[0] as { service_id: string | null }).service_id;
    const previousDateId = (currentResult.rows[0] as { availability_date_id: string | null }).availability_date_id;
    const columns: Record<string, string> = {
      serviceId: 'service_id', bookingDate: 'booking_date', bookedStartTime: 'booked_start_time',
      availabilityDateId: 'availability_date_id', availabilitySlotId: 'availability_slot_id',
      preferredLocation: 'preferred_location', numberOfPeople: 'number_of_people', specialRequests: 'special_requests', additionalNotes: 'additional_notes',
    };
    const values: unknown[] = []; const updates: string[] = [];
    for (const [key, column] of Object.entries(columns)) {
      const value = input[key as keyof UpdateStudioBookingDraftInput];
      if (value !== undefined) {
        values.push(value);
        updates.push(`${column} = $${values.length}${key === 'bookingDate' ? '::date' : key === 'bookedStartTime' ? '::time' : ''}`);
      }
    }
    if (input.bookingDate !== undefined) {
      values.push(null); updates.push(`availability_date_id = $${values.length}`);
      values.push(null); updates.push(`availability_slot_id = $${values.length}`);
      if (input.bookedStartTime === undefined) { values.push(null); updates.push(`booked_start_time = $${values.length}`); }
    }
    if (input.availabilityDateId !== undefined) {
      values.push(null); updates.push(`booking_date = $${values.length}`);
      values.push(null); updates.push(`booked_start_time = $${values.length}`);
      values.push(null); updates.push(`booked_end_time = $${values.length}`);
    }
    if (input.availabilityDateId !== undefined && input.availabilityDateId !== previousDateId && input.availabilitySlotId === undefined) {
      values.push(null); updates.push(`availability_slot_id = $${values.length}`);
    }
    if (updates.length) { values.push(id); await client.query(`UPDATE studio_bookings SET ${updates.join(', ')} WHERE id = $${values.length}`, values); }
    if (input.inspirationIds !== undefined) await syncDraftInspirations(client, id, input.inspirationIds);
    else if (input.serviceId !== undefined && input.serviceId !== previousServiceId) await syncDraftInspirations(client, id, []);
    const updated = await loadBooking(client, id, customerId);
    await client.query('COMMIT');
    return updated;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function submitStudioBookingDraft(id: string, customerId: string): Promise<StudioBooking | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const draftResult = await client.query('SELECT * FROM studio_bookings WHERE id = $1 AND customer_id = $2 FOR UPDATE', [id, customerId]);
    if (!draftResult.rows[0]) { await client.query('ROLLBACK'); return null; }
    const draft = draftResult.rows[0] as Record<string, unknown>;
    if (draft['submitted_at']) {
      const existing = await loadBooking(client, id, customerId, true);
      await client.query('COMMIT');
      return existing;
    }
    if (draft['status'] !== 'draft') throw AppError.conflict('Only a draft can be submitted');
    const serviceId = draft['service_id'] as string | null;
    const dateId = draft['availability_date_id'] as string | null;
    const slotId = draft['availability_slot_id'] as string | null;
    if (!serviceId) throw AppError.badRequest('Select a Studio service before submitting');
    let bookingDate = draft['booking_date'] ? dateString(draft['booking_date']) : null;
    let startTime = draft['booked_start_time'] ? String(draft['booked_start_time']).slice(0, 5) : null;
    if ((!bookingDate || !startTime) && dateId && slotId) {
      const legacySlot = await client.query(`SELECT d.availability_date, d.is_open AS date_open,
          s.start_time, s.end_time, s.is_open AS slot_open
        FROM studio_availability_dates d JOIN studio_availability_slots s ON s.availability_date_id = d.id
        WHERE d.id = $1 AND s.id = $2`, [dateId, slotId]);
      if (legacySlot.rows[0]) {
        const legacy = legacySlot.rows[0] as Record<string, unknown>;
        if (!(legacy['date_open'] as boolean) || !(legacy['slot_open'] as boolean)) throw AppError.conflict('The selected date or time is no longer available');
        bookingDate = dateString(legacy['availability_date']);
        startTime = String(legacy['start_time']).slice(0, 5);
      }
    }
    if (!bookingDate || !startTime) throw AppError.badRequest('Select an available date and hourly start time before submitting');
    if (!(draft['preferred_location'] as string | null)?.trim()) throw AppError.badRequest('Preferred location is required');
    if (!draft['number_of_people']) throw AppError.badRequest('Number of people is required');

    const serviceResult = await client.query(`SELECT id, duration_minutes FROM studio_services WHERE id = $1 AND is_active = true FOR SHARE`, [serviceId]);
    if (!serviceResult.rows.length) throw AppError.conflict('The selected Studio service is no longer active');

    await lockAvailabilityDate(client, bookingDate);
    const dateResult = await client.query('SELECT is_open FROM studio_availability_dates WHERE availability_date = $1::date FOR SHARE', [bookingDate]);
    if (dateResult.rows[0] && !(dateResult.rows[0] as { is_open: boolean }).is_open) throw AppError.conflict('The selected date is blocked by the studio');
    if (await findAvailabilityBlock(client, bookingDate)) throw AppError.conflict('The selected date is blocked by the studio');

    const [hourText, minuteText] = startTime.split(':');
    const hour = Number(hourText); const minute = Number(minuteText);
    const weekday = new Date(`${bookingDate}T00:00:00.000Z`).getUTCDay();
    const openingHour = weekday === 0 ? 13 : 9;
    if (!Number.isInteger(hour) || minute !== 0 || hour < openingHour || hour >= 18) {
      throw AppError.conflict('The selected time is outside the studio working hours');
    }
    const durationMinutes = (serviceResult.rows[0] as { duration_minutes: number | null }).duration_minutes ?? 60;
    const endMinute = hour * 60 + durationMinutes;
    if (endMinute > 19 * 60) throw AppError.conflict('The selected service does not fit within the studio working hours');
    const endTime = `${String(Math.floor(endMinute / 60)).padStart(2, '0')}:${String(endMinute % 60).padStart(2, '0')}`;
    const studioNow = getStudioDateAndTime();
    if (bookingDate < studioNow.date || (bookingDate === studioNow.date && startTime <= studioNow.time)) {
      throw AppError.conflict('The selected date and time have passed');
    }
    for (let occupiedHour = hour; occupiedHour < Math.ceil(endMinute / 60); occupiedHour++) {
      const occupiedStart = `${String(occupiedHour).padStart(2, '0')}:00`;
      const occupiedEnd = `${String(occupiedHour + 1).padStart(2, '0')}:00`;
      const bookedCount = await countBookingsOverlappingHour(client, bookingDate, occupiedStart, occupiedEnd, id);
      if (bookedCount >= 4) throw AppError.conflict(`The ${occupiedStart} booking hour has reached its capacity of 4`);
    }

    const selectedResult = await client.query('SELECT inspiration_id FROM studio_booking_inspirations WHERE booking_id = $1 ORDER BY inspiration_id', [id]);
    const selectedIds = (selectedResult.rows as { inspiration_id: string }[]).map((row) => row.inspiration_id);
    const inspirationResult = selectedIds.length ? await client.query(`SELECT id, kind, price FROM studio_inspirations
      WHERE id = ANY($1::uuid[]) AND is_active = true ORDER BY id FOR SHARE`, [selectedIds]) : { rows: [] };
    const inspirationRows = inspirationResult.rows as Array<{ id: string; kind: string; price: string | number | null }>;
    const serviceLinksResult = selectedIds.length ? await client.query(`SELECT inspiration_id FROM studio_service_inspirations
      WHERE service_id = $1 AND inspiration_id = ANY($2::uuid[]) ORDER BY inspiration_id FOR SHARE`, [serviceId, selectedIds]) : { rows: [] };
    if (inspirationRows.length !== selectedIds.length || serviceLinksResult.rows.length !== selectedIds.length) {
      throw AppError.badRequest('One or more selected inspirations are inactive or not associated with the selected service');
    }
    for (const inspiration of inspirationRows) {
      await client.query(`UPDATE studio_booking_inspirations SET makeup_price_snapshot = $3
        WHERE booking_id = $1 AND inspiration_id = $2`, [id, inspiration.id, inspiration.kind === 'makeup_look' ? inspiration.price : null]);
    }

    await client.query(`UPDATE studio_bookings SET status = 'pending_review', submitted_at = now(),
      availability_date_id = NULL, availability_slot_id = NULL,
      booking_date = $2::date, booked_start_time = $3::time, booked_end_time = $4::time WHERE id = $1`,
    [id, bookingDate, startTime, endTime]);
    const booking = await loadBooking(client, id, customerId, true);
    await client.query('COMMIT');
    return booking;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
