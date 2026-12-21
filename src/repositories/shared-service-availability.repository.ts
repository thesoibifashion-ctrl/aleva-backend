import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { formatSharedAvailabilityDate } from '../utils/shared-availability-date.js';
import type {
  SharedServiceAvailabilityDate, SharedServiceAvailabilityDateInput, SharedServiceAvailabilityFilter,
  SharedServiceAvailabilitySlotInput, SharedServiceType,
} from '../types/shared-service.types.js';

async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const value = await work(client); await client.query('COMMIT'); return value; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
function isoTimestamp(value: unknown): string { return new Date(value as string | Date).toISOString(); }
function time(value: unknown): string { return String(value).slice(0, 5); }
function mapRows(rows: Record<string, unknown>[], type: SharedServiceType): SharedServiceAvailabilityDate[] {
  const dates = new Map<string, SharedServiceAvailabilityDate>();
  for (const row of rows) {
    const id = row['date_id'] as string;
    let item = dates.get(id);
    if (!item) {
      item = {
        id, serviceId: row['service_id'] as string, serviceType: type,
        date: formatSharedAvailabilityDate(row['availability_date']), isOpen: row['date_is_open'] as boolean,
        notes: (row['notes'] as string | null) ?? null, slots: [],
      };
      dates.set(id, item);
    }
    if (!row['slot_id']) continue;
    const bookedCount = Number(row['booked_count'] ?? 0);
    const availableQuantity = row['available_quantity'] == null ? null : Number(row['available_quantity']);
    const bookedQuantity = Number(row['booked_quantity'] ?? 0);
    const remainingCapacity = Math.max(0, Number(row['capacity']) - bookedCount);
    const remainingQuantity = availableQuantity === null ? null : Math.max(0, availableQuantity - bookedQuantity);
    item.slots.push({
      id: row['slot_id'] as string, startTime: time(row['start_time']), endTime: time(row['end_time']),
      capacity: Number(row['capacity']), bookedCount, remainingCapacity, remainingQuantity,
      isOpen: row['slot_is_open'] as boolean,
      isAvailable: Boolean(row['date_is_open']) && Boolean(row['slot_is_open'])
        && (remainingQuantity === null ? remainingCapacity > 0 : remainingQuantity > 0),
    });
  }
  return [...dates.values()];
}

export async function listSharedServiceAvailability(
  type: SharedServiceType, serviceId: string, filter: SharedServiceAvailabilityFilter, publicOnly = false,
): Promise<SharedServiceAvailabilityDate[]> {
  const statusClause = filter.status === 'open' ? 'AND d.is_open = true' : filter.status === 'closed' ? 'AND d.is_open = false' : '';
  const publicClause = publicOnly ? 'AND d.is_open = true' : '';
  const result = await pool.query(`SELECT d.id AS date_id, d.service_id,
      to_char(d.availability_date, 'YYYY-MM-DD') AS availability_date, d.is_open AS date_is_open, d.notes,
      a.id AS slot_id, a.start_time, a.end_time, a.capacity, a.is_open AS slot_is_open,
      s.available_quantity,
      (SELECT COUNT(*)::int FROM service_bookings b WHERE b.is_test = false AND b.service_id = d.service_id
        AND b.service_type = d.service_type AND b.booking_date = d.availability_date
        AND b.status <> 'cancelled' AND b.start_time < a.end_time AND b.end_time > a.start_time) AS booked_count,
      (SELECT COALESCE(MAX(occupied_quantity), 0) FROM (
        SELECT SUM(delta) OVER (ORDER BY event_time, event_order ROWS UNBOUNDED PRECEDING) AS occupied_quantity
        FROM (
          SELECT GREATEST(b.start_time, a.start_time) AS event_time, b.rental_quantity AS delta, 1 AS event_order
          FROM service_bookings b WHERE b.is_test = false AND b.service_id = d.service_id AND b.service_type = 'rentals'
            AND b.booking_date = d.availability_date AND b.status <> 'cancelled'
            AND b.start_time < a.end_time AND b.end_time > a.start_time
          UNION ALL
          SELECT LEAST(b.end_time, a.end_time) AS event_time, -b.rental_quantity AS delta, 0 AS event_order
          FROM service_bookings b WHERE b.is_test = false AND b.service_id = d.service_id AND b.service_type = 'rentals'
            AND b.booking_date = d.availability_date AND b.status <> 'cancelled'
            AND b.start_time < a.end_time AND b.end_time > a.start_time
        ) events
      ) occupancy) AS booked_quantity
    FROM shared_service_availability_dates d JOIN shared_services s
      ON s.id = d.service_id AND s.service_type = d.service_type
    LEFT JOIN shared_service_availability_slots a ON a.availability_date_id = d.id
      AND a.service_id = d.service_id AND a.service_type = d.service_type
    WHERE d.service_type = $1 AND d.service_id = $2
      AND d.availability_date BETWEEN $3::date AND $4::date ${statusClause} ${publicClause}
    ORDER BY d.availability_date, a.start_time`, [type, serviceId, filter.from, filter.to]);
  return mapRows(result.rows as Record<string, unknown>[], type);
}
async function upsertDate(client: PoolClient, type: SharedServiceType, serviceId: string, input: SharedServiceAvailabilityDateInput): Promise<Record<string, unknown> | null> {
  const service = await client.query('SELECT id FROM shared_services WHERE id = $1 AND service_type = $2 FOR UPDATE', [serviceId, type]);
  if (!service.rows[0]) return null;
  const result = await client.query(`INSERT INTO shared_service_availability_dates(service_id, service_type, availability_date, is_open, notes)
    SELECT id, service_type, $3::date, $4, $5 FROM shared_services WHERE id = $1 AND service_type = $2
    ON CONFLICT(service_id, availability_date) DO UPDATE SET is_open = EXCLUDED.is_open, notes = EXCLUDED.notes
    RETURNING id, service_id, service_type, to_char(availability_date, 'YYYY-MM-DD') AS availability_date,
      is_open, notes, created_at, updated_at`,
  [serviceId, type, input.date, input.isOpen ?? true, input.notes ?? null]);
  return result.rows[0] as Record<string, unknown> | undefined ?? null;
}
export async function createSharedServiceAvailabilityDate(type: SharedServiceType, serviceId: string, input: SharedServiceAvailabilityDateInput): Promise<SharedServiceAvailabilityDate | null> {
  const row = await transaction((client) => upsertDate(client, type, serviceId, input));
  if (!row) return null;
  return { id: row['id'] as string, serviceId, serviceType: type, date: formatSharedAvailabilityDate(row['availability_date']),
    isOpen: row['is_open'] as boolean, notes: (row['notes'] as string | null) ?? null, slots: [] };
}
export async function bulkCreateSharedServiceAvailabilityDates(type: SharedServiceType, serviceId: string, dates: SharedServiceAvailabilityDateInput[]): Promise<SharedServiceAvailabilityDate[] | null> {
  return transaction(async (client) => {
    const result: SharedServiceAvailabilityDate[] = [];
    for (const input of dates) {
      const row = await upsertDate(client, type, serviceId, input);
      if (!row) return null;
      result.push({ id: row['id'] as string, serviceId, serviceType: type, date: formatSharedAvailabilityDate(row['availability_date']),
        isOpen: row['is_open'] as boolean, notes: (row['notes'] as string | null) ?? null, slots: [] });
    }
    return result;
  });
}
export async function updateSharedServiceAvailabilityDate(type: SharedServiceType, serviceId: string, dateId: string, input: { isOpen?: boolean; notes?: string | null }): Promise<string | null> {
  return transaction(async (client) => {
    const service = await client.query('SELECT id FROM shared_services WHERE id = $1 AND service_type = $2 FOR UPDATE', [serviceId, type]);
    if (!service.rows[0]) return null;
    const sets: string[] = []; const values: unknown[] = [];
    if (input.isOpen !== undefined) { values.push(input.isOpen); sets.push(`is_open = $${values.length}`); }
    if (input.notes !== undefined) { values.push(input.notes); sets.push(`notes = $${values.length}`); }
    values.push(type, serviceId, dateId);
    const result = await client.query(`UPDATE shared_service_availability_dates SET ${sets.join(', ')}
      WHERE service_type = $${values.length - 2} AND service_id = $${values.length - 1} AND id = $${values.length}
      RETURNING to_char(availability_date, 'YYYY-MM-DD') AS date`, values);
    return (result.rows[0] as { date: string } | undefined)?.date ?? null;
  });
}
export async function deleteSharedServiceAvailabilityDate(type: SharedServiceType, serviceId: string, dateId: string): Promise<boolean> {
  const result = await pool.query('DELETE FROM shared_service_availability_dates WHERE service_type = $1 AND service_id = $2 AND id = $3 RETURNING id', [type, serviceId, dateId]);
  return result.rows.length > 0;
}
export async function createSharedServiceAvailabilitySlot(type: SharedServiceType, serviceId: string, dateId: string, input: SharedServiceAvailabilitySlotInput): Promise<boolean> {
  const result = await pool.query(`INSERT INTO shared_service_availability_slots
      (availability_date_id, service_id, service_type, availability_date, start_time, end_time, capacity, is_open)
    SELECT d.id, d.service_id, d.service_type, d.availability_date, $4::time, $5::time, $6, $7
    FROM shared_service_availability_dates d WHERE d.id = $1 AND d.service_id = $2 AND d.service_type = $3
    RETURNING id`, [dateId, serviceId, type, input.startTime, input.endTime, input.capacity ?? 1, input.isOpen ?? true]);
  return result.rows.length > 0;
}
export async function updateSharedServiceAvailabilitySlot(type: SharedServiceType, serviceId: string, slotId: string, input: Partial<SharedServiceAvailabilitySlotInput>): Promise<boolean> {
  const columns: Record<string, string> = { startTime: 'start_time', endTime: 'end_time', capacity: 'capacity', isOpen: 'is_open' };
  const values: unknown[] = []; const sets: string[] = [];
  for (const [key, column] of Object.entries(columns)) {
    const value = input[key as keyof SharedServiceAvailabilitySlotInput];
    if (value !== undefined) { values.push(value); sets.push(`${column} = $${values.length}${key.endsWith('Time') ? '::time' : ''}`); }
  }
  if (!sets.length) return false;
  values.push(type, serviceId, slotId);
  const result = await pool.query(`UPDATE shared_service_availability_slots SET ${sets.join(', ')}
    WHERE service_type = $${values.length - 2} AND service_id = $${values.length - 1} AND id = $${values.length} RETURNING id`, values);
  return result.rows.length > 0;
}
export async function deleteSharedServiceAvailabilitySlot(type: SharedServiceType, serviceId: string, slotId: string): Promise<boolean> {
  const result = await pool.query('DELETE FROM shared_service_availability_slots WHERE service_type = $1 AND service_id = $2 AND id = $3 RETURNING id', [type, serviceId, slotId]);
  return result.rows.length > 0;
}
