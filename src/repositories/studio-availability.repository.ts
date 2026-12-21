import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { getStudioDateAndTime } from '../utils/studioTime.js';
import type {
  AvailabilityDateFilter, CreateAvailabilityBlockInput, StudioAvailabilityBlock,
  StudioHourlyAvailability, UpdateAvailabilityBlockInput,
} from '../types/studio-availability.types.js';

const CAPACITY = 4;
function isoDate(value: unknown): string { return String(value).slice(0, 10); }
function timestamp(value: unknown): string { return new Date(value as string | Date).toISOString(); }
function mapBlock(row: Record<string, unknown>): StudioAvailabilityBlock {
  return {
    id: row['id'] as string, date: isoDate(row['availability_date']),
    notes: (row['notes'] as string | null) ?? null, isBlocked: !(row['is_open'] as boolean),
    createdAt: timestamp(row['created_at']), updatedAt: timestamp(row['updated_at']),
  };
}
async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await fn(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function lockDate(client: PoolClient, date: string): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 731))', [`studio:${date}`]);
}

export async function listAvailabilityBlocks(filter: AvailabilityDateFilter): Promise<StudioAvailabilityBlock[]> {
  const result = await pool.query(`SELECT id, to_char(availability_date, 'YYYY-MM-DD') AS availability_date,
      notes, is_open, created_at, updated_at
    FROM studio_availability_dates WHERE is_open = false
      AND availability_date >= $1::date AND availability_date <= $2::date
    ORDER BY availability_date`, [filter.from, filter.to]);
  return (result.rows as Record<string, unknown>[]).map(mapBlock);
}

export async function createAvailabilityBlock(input: CreateAvailabilityBlockInput): Promise<StudioAvailabilityBlock> {
  return withTransaction(async (client) => {
    await lockDate(client, input.date);
    const result = await client.query(`INSERT INTO studio_availability_dates (availability_date, is_open, notes)
      VALUES ($1::date, false, $2)
      ON CONFLICT (availability_date) DO UPDATE SET is_open = false, notes = EXCLUDED.notes
      RETURNING id, availability_date, notes, is_open, created_at, updated_at`, [input.date, input.notes ?? null]);
    return mapBlock(result.rows[0] as Record<string, unknown>);
  });
}

export async function updateAvailabilityBlock(id: string, input: UpdateAvailabilityBlockInput): Promise<StudioAvailabilityBlock | null> {
  return withTransaction(async (client) => {
    const initial = await client.query('SELECT availability_date FROM studio_availability_dates WHERE id = $1', [id]);
    if (!initial.rows[0]) return null;
    const date = isoDate((initial.rows[0] as { availability_date: unknown }).availability_date);
    await lockDate(client, date);
    const locked = await client.query('SELECT id FROM studio_availability_dates WHERE id = $1 FOR UPDATE', [id]);
    if (!locked.rows[0]) return null;
    const values: unknown[] = [];
    const updates: string[] = [];
    if (input.isBlocked !== undefined) { values.push(!input.isBlocked); updates.push(`is_open = $${values.length}`); }
    if (input.notes !== undefined) { values.push(input.notes); updates.push(`notes = $${values.length}`); }
    values.push(id);
    const result = await client.query(`UPDATE studio_availability_dates SET ${updates.join(', ')} WHERE id = $${values.length}
      RETURNING id, availability_date, notes, is_open, created_at, updated_at`, values);
    return result.rows[0] ? mapBlock(result.rows[0] as Record<string, unknown>) : null;
  });
}

function minuteOfDay(value: unknown): number {
  const [hours, minutes] = String(value).split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}
function dateList(from: string, to: string): string[] {
  const first = Date.parse(`${from}T00:00:00.000Z`);
  const last = Date.parse(`${to}T00:00:00.000Z`);
  const dates: string[] = [];
  for (let time = first; time <= last; time += 86_400_000) dates.push(new Date(time).toISOString().slice(0, 10));
  return dates;
}

export async function getPublicAvailability(filter: AvailabilityDateFilter): Promise<{
  unavailableDates: Array<{ date: string; notes: string | null }>;
  slots: StudioHourlyAvailability[];
}> {
  const dates = dateList(filter.from, filter.to);
  const result = await pool.query(`SELECT to_char(availability_date, 'YYYY-MM-DD') AS availability_date, notes FROM studio_availability_dates
    WHERE is_open = false AND availability_date >= $1::date AND availability_date <= $2::date`, [filter.from, filter.to]);
  const blocked = new Map((result.rows as Array<{ availability_date: unknown; notes: string | null }>)
    .map((row) => [isoDate(row.availability_date), row.notes]));
  const bookingResult = await pool.query(`SELECT booking_date, booked_start_time, booked_end_time
    FROM studio_bookings
    WHERE booking_date >= $1::date AND booking_date <= $2::date
      AND is_test = false AND submitted_at IS NOT NULL AND status IN ('pending_review', 'in_progress', 'completed')`, [filter.from, filter.to]);
  const bookings = bookingResult.rows as Array<{ booking_date: unknown; booked_start_time: unknown; booked_end_time: unknown }>;
  const now = getStudioDateAndTime();
  const slots: StudioHourlyAvailability[] = [];
  for (const date of dates) {
    if (blocked.has(date)) continue;
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    const openingHour = weekday === 0 ? 13 : 9;
    for (let hour = openingHour; hour < 19; hour++) {
      const startMinute = hour * 60;
      const endMinute = startMinute + 60;
      const startTime = `${String(hour).padStart(2, '0')}:00`;
      const endTime = `${String(hour + 1).padStart(2, '0')}:00`;
      const bookedCount = bookings.filter((booking) => isoDate(booking.booking_date) === date &&
        minuteOfDay(booking.booked_start_time) < endMinute && minuteOfDay(booking.booked_end_time) > startMinute).length;
      const remainingCapacity = Math.max(0, CAPACITY - bookedCount);
      const isPast = date < now.date || (date === now.date && startTime <= now.time);
      slots.push({ date, startTime, endTime, capacity: CAPACITY, bookedCount, remainingCapacity, isAvailable: remainingCapacity > 0 && !isPast });
    }
  }
  return {
    unavailableDates: [...blocked.entries()].map(([date, notes]) => ({ date, notes })),
    slots,
  };
}

export async function countBookingsOverlappingHour(client: PoolClient, date: string, startTime: string, endTime: string, excludeBookingId: string): Promise<number> {
  const result = await client.query(`SELECT COUNT(*)::int AS count FROM studio_bookings
    WHERE booking_date = $1::date AND is_test = false AND submitted_at IS NOT NULL
      AND status IN ('pending_review', 'in_progress', 'completed')
      AND id <> $4 AND booked_start_time < $3::time AND booked_end_time > $2::time`,
  [date, startTime, endTime, excludeBookingId]);
  return Number((result.rows[0] as { count: number }).count);
}

export async function lockAvailabilityDate(client: PoolClient, date: string): Promise<void> {
  await lockDate(client, date);
}

export async function findAvailabilityBlock(client: PoolClient, date: string): Promise<{ id: string; date: string } | null> {
  const result = await client.query(`SELECT id, availability_date FROM studio_availability_dates
    WHERE availability_date = $1::date AND is_open = false FOR SHARE`, [date]);
  const row = result.rows[0] as { id: string; availability_date: unknown } | undefined;
  return row ? { id: row.id, date: isoDate(row.availability_date) } : null;
}
