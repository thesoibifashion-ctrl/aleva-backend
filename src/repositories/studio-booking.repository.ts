import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { getStudioDateAndTime } from '../utils/studioTime.js';
import { countBookingsOverlappingHour, findAvailabilityBlock, lockAvailabilityDate } from './studio-availability.repository.js';
import type {
  AdminStudioBookingFilters, CreateDirectStudioBookingInput, StudioBooking,
  StudioBookingItem, StudioBookingPayment, StudioBookingPaymentDecisionInput, SubmitStudioBookingPaymentProofInput,
  SubmittedStudioBookingStatus, UpdateStudioBookingDraftInput, UpdateSubmittedStudioBookingInput,
} from '../types/studio-booking.types.js';

const bookingSelect = `SELECT b.id, b.status, b.submitted_at, b.customer_id,
  b.service_id, b.availability_date_id, b.availability_slot_id, b.booking_date,
  b.booked_start_time, b.booked_end_time, b.preferred_location,
  b.number_of_people, b.special_requests, b.additional_notes, b.items, b.booking_total,
  b.email AS booking_email, b.phone_number AS booking_phone_number,
  b.makeup_start_date, b.makeup_start_time, b.makeup_end_date, b.makeup_end_time, b.created_at, b.updated_at,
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
    WHERE bi.booking_id = b.id), '[]'::json) AS inspirations,
  bp.id AS payment_id, bp.payment_type, bp.amount AS payment_amount, bp.payment_status,
  bp.receipt_url, bp.receipt_public_id, bp.payment_rejection_reason,
  bp.reviewed_by, reviewer.full_name AS reviewer_name, bp.reviewed_at,
  bp.created_at AS payment_created_at, bp.updated_at AS payment_updated_at
  FROM studio_bookings b
  JOIN profiles p ON p.id = b.customer_id
  LEFT JOIN studio_services s ON s.id = b.service_id
  LEFT JOIN studio_availability_dates ad ON ad.id = b.availability_date_id
  LEFT JOIN studio_availability_slots sl ON sl.id = b.availability_slot_id
    AND sl.availability_date_id = b.availability_date_id
  LEFT JOIN studio_booking_payments bp ON bp.booking_id = b.id
  LEFT JOIN profiles reviewer ON reviewer.id = bp.reviewed_by`;

function dateString(value: unknown): string { return String(value).slice(0, 10); }
function dateTime(value: unknown): string | null { return value ? new Date(value as string | Date).toISOString() : null; }
function nullableNumber(value: unknown): number | null { return value === null || value === undefined ? null : Number(value); }
function mapBooking(row: Record<string, unknown>): StudioBooking {
  const hasDate = row['detail_date_id'] !== null && row['detail_date_id'] !== undefined;
  const hasSlot = row['detail_slot_id'] !== null && row['detail_slot_id'] !== undefined;
  const hasBookingDate = row['booking_date'] !== null && row['booking_date'] !== undefined;
  const inspirationRows = (row['inspirations'] as Record<string, unknown>[] | null) ?? [];
  const items = Array.isArray(row['items']) ? row['items'] as StudioBookingItem[] : [];
  const serviceSnapshot = items.find((item) => item.itemType === 'studio_service');
  const payment = row['payment_id'] ? {
    id: row['payment_id'] as string,
    paymentType: 'studio' as const,
    amount: nullableNumber(row['payment_amount']),
    paymentStatus: row['payment_status'] as StudioBookingPayment['paymentStatus'],
    receiptUrl: (row['receipt_url'] as string | null) ?? null,
    receiptPublicId: (row['receipt_public_id'] as string | null) ?? null,
    paymentRejectionReason: (row['payment_rejection_reason'] as string | null) ?? null,
    reviewedBy: row['reviewed_by'] ? { id: row['reviewed_by'] as string, fullName: (row['reviewer_name'] as string | null) ?? null } : null,
    reviewedAt: dateTime(row['reviewed_at']),
    createdAt: dateTime(row['payment_created_at'])!,
    updatedAt: dateTime(row['payment_updated_at'])!,
  } : null;
  return {
    id: row['id'] as string,
    status: row['status'] as StudioBooking['status'],
    submittedAt: dateTime(row['submitted_at']),
    items,
    total: nullableNumber(row['booking_total']),
    makeupSchedule: row['makeup_start_time'] !== null && row['makeup_start_time'] !== undefined
      && row['makeup_end_time'] !== null && row['makeup_end_time'] !== undefined
      ? {
        startDate: dateString(row['makeup_start_date']), startTime: String(row['makeup_start_time']).slice(0, 5),
        endDate: dateString(row['makeup_end_date']), endTime: String(row['makeup_end_time']).slice(0, 5),
      }
      : null,
    payment,
    email: (row['booking_email'] as string | null) ?? null,
    phoneNumber: (row['booking_phone_number'] as string | null) ?? null,
    customer: {
      id: row['customer_id'] as string,
      fullName: row['customer_full_name'] as string,
      email: row['customer_email'] as string,
      phone: (row['customer_phone'] as string | null) ?? null,
    },
    service: serviceSnapshot ? {
      id: serviceSnapshot.originalId,
      name: serviceSnapshot.name,
      slug: serviceSnapshot.slug ?? '',
      description: serviceSnapshot.description,
      tagline: serviceSnapshot.tagline,
      startingPrice: serviceSnapshot.unitPrice,
      durationMinutes: serviceSnapshot.durationMinutes,
      estimatedPhotoCount: serviceSnapshot.estimatedPhotoCount,
      coverImageUrl: serviceSnapshot.imageUrl,
    } : row['detail_service_id'] ? {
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
    inspirations: items.some((item) => item.itemType === 'inspiration') ? items
      .filter((item) => item.itemType === 'inspiration').map((item) => ({
        id: item.originalId, title: item.name, imageUrl: item.imageUrl ?? '',
        kind: item.kind ?? 'photo_inspiration', configuredPrice: item.unitPrice,
        makeupPriceSnapshot: item.kind === 'makeup_look' ? item.unitPrice : null,
      })) : inspirationRows.map((inspiration) => ({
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

interface BookingCatalogSnapshot {
  items: StudioBookingItem[];
  total: number;
  serviceDurationMinutes: number;
  makeupDurationMinutes: number;
}

async function createBookingCatalogSnapshot(
  client: PoolClient,
  serviceId: string,
  inspirationIds: string[],
  makeupServiceIds: string[],
): Promise<BookingCatalogSnapshot> {
  const serviceResult = await client.query(`SELECT id, name, slug, description, tagline, starting_price, duration_minutes,
      estimated_photo_count, cover_image_url, cover_image_public_id
    FROM studio_services WHERE id = $1 AND is_active = true FOR SHARE`, [serviceId]);
  const service = serviceResult.rows[0] as Record<string, unknown> | undefined;
  if (!service) throw AppError.conflict('The selected Studio service is no longer active');
  if (service['starting_price'] === null) throw AppError.conflict('The selected Studio service does not have a configured base price');

  const inspirationResult = inspirationIds.length ? await client.query(`SELECT id, title, description, image_url, image_public_id, kind, price
    FROM studio_inspirations WHERE id = ANY($1::uuid[]) AND is_active = true ORDER BY id FOR SHARE`, [inspirationIds]) : { rows: [] };
  const linksResult = inspirationIds.length ? await client.query(`SELECT inspiration_id FROM studio_service_inspirations
    WHERE service_id = $1 AND inspiration_id = ANY($2::uuid[]) ORDER BY inspiration_id FOR SHARE`, [serviceId, inspirationIds]) : { rows: [] };
  const makeupResult = makeupServiceIds.length ? await client.query(`SELECT id, name, description, slug, starting_price, duration_minutes, images
    FROM makeup_services WHERE id = ANY($1::uuid[]) AND is_active = true ORDER BY id FOR SHARE`, [makeupServiceIds]) : { rows: [] };
  if (inspirationResult.rows.length !== inspirationIds.length || linksResult.rows.length !== inspirationIds.length) {
    throw AppError.badRequest('One or more selected inspirations are inactive or not associated with the selected service');
  }
  if (makeupResult.rows.length !== makeupServiceIds.length) {
    throw AppError.badRequest('One or more selected Makeup services are inactive or do not exist');
  }

  const inspirationById = new Map((inspirationResult.rows as Record<string, unknown>[]).map((row) => [row['id'] as string, row]));
  const makeupById = new Map((makeupResult.rows as Record<string, unknown>[]).map((row) => [row['id'] as string, row]));
  const servicePrice = Number(service['starting_price']);
  const items: StudioBookingItem[] = [{
    itemType: 'studio_service', originalId: service['id'] as string, slug: service['slug'] as string,
    name: service['name'] as string, description: (service['description'] as string | null) ?? null,
    tagline: (service['tagline'] as string | null) ?? null,
    imageUrl: (service['cover_image_url'] as string | null) ?? null,
    imagePublicId: (service['cover_image_public_id'] as string | null) ?? null,
    images: [], kind: null, quantity: 1, unitPrice: servicePrice, subtotal: servicePrice,
    durationMinutes: Number(service['duration_minutes'] ?? 60),
    estimatedPhotoCount: nullableNumber(service['estimated_photo_count']),
  }];

  for (const id of inspirationIds) {
    const row = inspirationById.get(id)!;
    const unitPrice = row['price'] === null ? 0 : Number(row['price']);
    items.push({
      itemType: 'inspiration', originalId: id, slug: null, name: row['title'] as string,
      description: (row['description'] as string | null) ?? null,
      tagline: null,
      imageUrl: row['image_url'] as string, imagePublicId: row['image_public_id'] as string,
      images: [], kind: row['kind'] as StudioBookingItem['kind'], quantity: 1,
      unitPrice, subtotal: unitPrice, durationMinutes: null, estimatedPhotoCount: null,
    });
  }

  let makeupDurationMinutes = 0;
  for (const id of makeupServiceIds) {
    const row = makeupById.get(id)!;
    if (row['starting_price'] === null) throw AppError.conflict(`Makeup service "${String(row['name'])}" does not have a configured base price`);
    if (row['duration_minutes'] === null) throw AppError.conflict(`Makeup service "${String(row['name'])}" does not have a configured duration`);
    const unitPrice = Number(row['starting_price']);
    const durationMinutes = Number(row['duration_minutes']);
    const imagesValue = row['images'];
    const images = Array.isArray(imagesValue) ? imagesValue.filter((image): image is string => typeof image === 'string') : [];
    makeupDurationMinutes += durationMinutes;
    items.push({
      itemType: 'makeup', originalId: id, slug: row['slug'] as string, name: row['name'] as string,
      description: (row['description'] as string | null) ?? null,
      tagline: null,
      imageUrl: images[0] ?? null, imagePublicId: null, images, kind: null,
      quantity: 1, unitPrice, subtotal: unitPrice, durationMinutes, estimatedPhotoCount: null,
    });
  }

  return {
    items,
    total: Math.round((items.reduce((sum, item) => sum + item.subtotal, 0) + Number.EPSILON) * 100) / 100,
    serviceDurationMinutes: Number(service['duration_minutes'] ?? 60),
    makeupDurationMinutes,
  };
}

function timeFromMinutes(minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

function makeupSchedule(bookingDate: string, photoshootStart: string, makeupDurationMinutes: number): { startDate: string; startTime: string; endDate: string; endTime: string } | null {
  if (makeupDurationMinutes === 0) return null;
  const start = new Date(`${bookingDate}T${photoshootStart}:00.000Z`);
  start.setUTCMinutes(start.getUTCMinutes() - makeupDurationMinutes);
  if (Number.isNaN(start.getTime())) throw AppError.conflict('The selected Makeup durations cannot be scheduled');
  return {
    startDate: start.toISOString().slice(0, 10),
    startTime: start.toISOString().slice(11, 16),
    endDate: bookingDate,
    endTime: photoshootStart,
  };
}

async function createStudioPaymentRecord(client: PoolClient, bookingId: string, amount: number): Promise<void> {
  await client.query(`INSERT INTO studio_booking_payments (booking_id, amount, payment_type, payment_status)
    VALUES ($1, $2, 'studio', 'unpaid')`, [bookingId, amount]);
}

export async function createStudioBookingDraft(customerId: string): Promise<StudioBooking> {
  const result = await pool.query("INSERT INTO studio_bookings (customer_id, status) VALUES ($1, 'draft') RETURNING id", [customerId]);
  const booking = await loadBooking(pool, (result.rows[0] as { id: string }).id, customerId);
  if (!booking) throw new Error('Created Studio booking draft was not found');
  return booking;
}

export async function createDirectStudioBooking(
  customerId: string,
  input: CreateDirectStudioBookingInput,
): Promise<StudioBooking> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bookingId = randomUUID();
    const catalog = await createBookingCatalogSnapshot(client, input.serviceId, input.inspirationIds, input.makeupServiceIds);

    await lockAvailabilityDate(client, input.bookingDate);
    const dateResult = await client.query('SELECT is_open FROM studio_availability_dates WHERE availability_date = $1::date FOR SHARE', [input.bookingDate]);
    if (dateResult.rows[0] && !(dateResult.rows[0] as { is_open: boolean }).is_open) throw AppError.conflict('The selected date is blocked by the studio');
    if (await findAvailabilityBlock(client, input.bookingDate)) throw AppError.conflict('The selected date is blocked by the studio');

    const [hourText, minuteText] = input.bookedStartTime.split(':');
    const hour = Number(hourText); const minute = Number(minuteText);
    const weekday = new Date(`${input.bookingDate}T00:00:00.000Z`).getUTCDay();
    const openingHour = weekday === 0 ? 13 : 9;
    if (!Number.isInteger(hour) || minute !== 0 || hour < openingHour || hour >= 18) {
      throw AppError.conflict('The selected time is outside the studio working hours');
    }
    const startMinute = hour * 60 + minute;
    const endMinute = startMinute + catalog.serviceDurationMinutes;
    if (endMinute > 19 * 60) throw AppError.conflict('The selected service does not fit within the studio working hours');
    const endTime = timeFromMinutes(endMinute);
    const studioNow = getStudioDateAndTime();
    if (input.bookingDate < studioNow.date || (input.bookingDate === studioNow.date && input.bookedStartTime <= studioNow.time)) {
      throw AppError.conflict('The selected date and time have passed');
    }
    for (let occupiedHour = hour; occupiedHour < Math.ceil(endMinute / 60); occupiedHour++) {
      const occupiedStart = `${String(occupiedHour).padStart(2, '0')}:00`;
      const occupiedEnd = `${String(occupiedHour + 1).padStart(2, '0')}:00`;
      const bookedCount = await countBookingsOverlappingHour(client, input.bookingDate, occupiedStart, occupiedEnd, bookingId);
      if (bookedCount >= 4) throw AppError.conflict(`The ${occupiedStart} booking hour has reached its capacity of 4`);
    }

    const makeup = makeupSchedule(input.bookingDate, input.bookedStartTime, catalog.makeupDurationMinutes);
    await client.query(`INSERT INTO studio_bookings (
        id, customer_id, status, service_id, booking_date, booked_start_time, booked_end_time,
        preferred_location, number_of_people, special_requests, additional_notes, email, phone_number, submitted_at,
        items, booking_total, makeup_start_date, makeup_start_time, makeup_end_date, makeup_end_time
      ) VALUES ($1, $2, 'pending_review', $3, $4::date, $5::time, $6::time, $7, $8, $9, $10, $11, $12,
        now(), $13::jsonb, $14, $15::date, $16::time, $17::date, $18::time)`, [
      bookingId, customerId, input.serviceId, input.bookingDate, input.bookedStartTime, endTime,
      input.preferredLocation, input.numberOfPeople, input.specialRequests ?? null, input.additionalNotes ?? null,
      input.email ?? null, input.phoneNumber ?? null, JSON.stringify(catalog.items), catalog.total,
      makeup?.startDate ?? null, makeup?.startTime ?? null, makeup?.endDate ?? null, makeup?.endTime ?? null,
    ]);
    await syncDraftInspirations(client, bookingId, input.inspirationIds);
    await createStudioPaymentRecord(client, bookingId, catalog.total);
    const booking = await loadBooking(client, bookingId, customerId, true);
    if (!booking) throw new Error('Created Studio booking was not found');
    await client.query('COMMIT');
    return booking;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function updateSubmittedStudioBooking(
  id: string,
  customerId: string,
  input: UpdateSubmittedStudioBookingInput,
): Promise<StudioBooking | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const currentResult = await client.query(`SELECT service_id, booking_date, booked_start_time,
        preferred_location, number_of_people, special_requests, additional_notes, email, phone_number, items
      FROM studio_bookings WHERE id = $1 AND customer_id = $2 AND submitted_at IS NOT NULL FOR UPDATE`, [id, customerId]);
    const current = currentResult.rows[0] as Record<string, unknown> | undefined;
    if (!current) { await client.query('ROLLBACK'); return null; }

    const paymentResult = await client.query(`SELECT payment_status, receipt_url, receipt_public_id
      FROM studio_booking_payments WHERE booking_id = $1 FOR UPDATE`, [id]);
    const payment = paymentResult.rows[0] as { payment_status: string; receipt_url: string | null; receipt_public_id: string | null } | undefined;
    if (!payment) throw AppError.conflict('Payment record is not available for this booking');
    if (payment.receipt_url !== null || payment.receipt_public_id !== null) {
      throw AppError.conflict('A Studio booking cannot be edited after payment proof has been uploaded');
    }
    if (payment.payment_status !== 'unpaid') throw AppError.conflict(`A booking with payment status ${payment.payment_status} cannot be edited`);

    const serviceId = input.serviceId ?? current['service_id'] as string | null;
    if (!serviceId) throw AppError.badRequest('Select a Studio service before updating the booking');
    const bookingDate = input.bookingDate ?? dateString(current['booking_date']);
    const bookedStartTime = input.bookedStartTime ?? String(current['booked_start_time']).slice(0, 5);
    const preferredLocation = input.preferredLocation ?? current['preferred_location'] as string;
    const numberOfPeople = input.numberOfPeople ?? Number(current['number_of_people']);
    const specialRequests = input.specialRequests !== undefined ? input.specialRequests : current['special_requests'] as string | null;
    const additionalNotes = input.notes !== undefined ? input.notes
      : input.additionalNotes !== undefined ? input.additionalNotes : current['additional_notes'] as string | null;
    const email = input.email ?? current['email'] as string | null;
    const phoneNumber = input.phoneNumber ?? current['phone_number'] as string | null;

    let inspirationIds = input.inspirationIds;
    if (inspirationIds === undefined) {
      const currentItems = Array.isArray(current['items']) ? current['items'] as StudioBookingItem[] : [];
      inspirationIds = currentItems.some((item) => item.itemType === 'inspiration')
        ? currentItems.filter((item) => item.itemType === 'inspiration').map((item) => item.originalId)
        : ((await client.query('SELECT inspiration_id FROM studio_booking_inspirations WHERE booking_id = $1 ORDER BY inspiration_id', [id])).rows as { inspiration_id: string }[])
          .map((row) => row.inspiration_id);
    }
    const currentItems = Array.isArray(current['items']) ? current['items'] as StudioBookingItem[] : [];
    const makeupServiceIds = input.makeupServiceIds ?? currentItems
      .filter((item) => item.itemType === 'makeup').map((item) => item.originalId);
    const catalog = await createBookingCatalogSnapshot(client, serviceId, inspirationIds, makeupServiceIds);

    await lockAvailabilityDate(client, bookingDate);
    const dateResult = await client.query('SELECT is_open FROM studio_availability_dates WHERE availability_date = $1::date FOR SHARE', [bookingDate]);
    if (dateResult.rows[0] && !(dateResult.rows[0] as { is_open: boolean }).is_open) throw AppError.conflict('The selected date is blocked by the studio');
    if (await findAvailabilityBlock(client, bookingDate)) throw AppError.conflict('The selected date is blocked by the studio');

    const [hourText, minuteText] = bookedStartTime.split(':');
    const hour = Number(hourText); const minute = Number(minuteText);
    const weekday = new Date(`${bookingDate}T00:00:00.000Z`).getUTCDay();
    const openingHour = weekday === 0 ? 13 : 9;
    if (!Number.isInteger(hour) || minute !== 0 || hour < openingHour || hour >= 18) {
      throw AppError.conflict('The selected time is outside the studio working hours');
    }
    const startMinute = hour * 60 + minute;
    const endMinute = startMinute + catalog.serviceDurationMinutes;
    if (endMinute > 19 * 60) throw AppError.conflict('The selected service does not fit within the studio working hours');
    const endTime = timeFromMinutes(endMinute);
    const studioNow = getStudioDateAndTime();
    if (bookingDate < studioNow.date || (bookingDate === studioNow.date && bookedStartTime <= studioNow.time)) {
      throw AppError.conflict('The selected date and time have passed');
    }
    for (let occupiedHour = hour; occupiedHour < Math.ceil(endMinute / 60); occupiedHour++) {
      const occupiedStart = `${String(occupiedHour).padStart(2, '0')}:00`;
      const occupiedEnd = `${String(occupiedHour + 1).padStart(2, '0')}:00`;
      const bookedCount = await countBookingsOverlappingHour(client, bookingDate, occupiedStart, occupiedEnd, id);
      if (bookedCount >= 4) throw AppError.conflict(`The ${occupiedStart} booking hour has reached its capacity of 4`);
    }

    const makeup = makeupSchedule(bookingDate, bookedStartTime, catalog.makeupDurationMinutes);
    await syncDraftInspirations(client, id, inspirationIds);
    await client.query(`UPDATE studio_bookings SET service_id = $2, booking_date = $3::date,
      booked_start_time = $4::time, booked_end_time = $5::time, availability_date_id = NULL,
      availability_slot_id = NULL, preferred_location = $6, number_of_people = $7,
      special_requests = $8, additional_notes = $9, email = $10, phone_number = $11,
      items = $12::jsonb, booking_total = $13, makeup_start_date = $14::date,
      makeup_start_time = $15::time, makeup_end_date = $16::date, makeup_end_time = $17::time
      WHERE id = $1`, [id, serviceId, bookingDate, bookedStartTime, endTime, preferredLocation,
      numberOfPeople, specialRequests, additionalNotes, email, phoneNumber, JSON.stringify(catalog.items), catalog.total,
      makeup?.startDate ?? null, makeup?.startTime ?? null, makeup?.endDate ?? null, makeup?.endTime ?? null]);
    await client.query(`UPDATE studio_booking_payments SET amount = $2 WHERE booking_id = $1`, [id, catalog.total]);
    const updated = await loadBooking(client, id, customerId, true);
    await client.query('COMMIT');
    return updated;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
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
export async function findSubmittedStudioBookingAdmin(id: string, clientOrPool: PoolClient | typeof pool = pool): Promise<StudioBooking | null> {
  const result = await clientOrPool.query(`${bookingSelect} WHERE b.id = $1 AND b.submitted_at IS NOT NULL`, [id]);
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
  if (filters.paymentStatus) {
    values.push(filters.paymentStatus);
    clauses.push(`EXISTS (SELECT 1 FROM studio_booking_payments filter_payment
      WHERE filter_payment.booking_id = b.id AND filter_payment.payment_status = $${values.length})`);
  }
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

export async function submitStudioBookingPaymentProof(
  id: string,
  customerId: string,
  input: SubmitStudioBookingPaymentProofInput,
): Promise<StudioBooking | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const booking = await client.query(`SELECT id FROM studio_bookings
      WHERE id = $1 AND customer_id = $2 AND submitted_at IS NOT NULL FOR UPDATE`, [id, customerId]);
    if (!booking.rows[0]) { await client.query('ROLLBACK'); return null; }
    const paymentResult = await client.query(`SELECT id, payment_status FROM studio_booking_payments
      WHERE booking_id = $1 FOR UPDATE`, [id]);
    const payment = paymentResult.rows[0] as { id: string; payment_status: StudioBookingPayment['paymentStatus'] } | undefined;
    if (!payment) throw AppError.conflict('Payment record is not available for this booking');
    if (payment.payment_status !== 'unpaid') {
      throw AppError.conflict(`Payment proof cannot be submitted while payment status is ${payment.payment_status}`);
    }
    await client.query(`UPDATE studio_booking_payments SET receipt_url = $2, receipt_public_id = $3,
      payment_status = 'pending_approval', payment_rejection_reason = NULL, reviewed_by = NULL, reviewed_at = NULL
      WHERE id = $1`, [payment.id, input.receiptUrl, input.receiptPublicId]);
    const result = await loadBooking(client, id, customerId, true);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function decideStudioBookingPayment(
  id: string,
  adminProfileId: string,
  input: StudioBookingPaymentDecisionInput,
): Promise<StudioBooking | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const booking = await client.query(`SELECT id FROM studio_bookings
      WHERE id = $1 AND submitted_at IS NOT NULL FOR UPDATE`, [id]);
    if (!booking.rows[0]) { await client.query('ROLLBACK'); return null; }
    const paymentResult = await client.query(`SELECT id, payment_status FROM studio_booking_payments
      WHERE booking_id = $1 FOR UPDATE`, [id]);
    const payment = paymentResult.rows[0] as { id: string; payment_status: StudioBookingPayment['paymentStatus'] } | undefined;
    if (!payment) throw AppError.conflict('Payment record is not available for this booking');
    if (payment.payment_status !== 'pending_approval') {
      throw AppError.conflict(`Payment cannot be reviewed while payment status is ${payment.payment_status}`);
    }
    const reason = input.paymentStatus === 'rejected' ? input.paymentRejectionReason : null;
    await client.query(`UPDATE studio_booking_payments SET payment_status = $2,
      payment_rejection_reason = $3, reviewed_by = $4, reviewed_at = now()
      WHERE id = $1`, [payment.id, input.paymentStatus, reason, adminProfileId]);
    const result = await findSubmittedStudioBookingAdmin(id, client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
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
      email: 'email', phoneNumber: 'phone_number',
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
    const catalog = await createBookingCatalogSnapshot(client, serviceId, selectedIds, []);
    for (const item of catalog.items.filter((entry) => entry.itemType === 'inspiration')) {
      await client.query(`UPDATE studio_booking_inspirations SET makeup_price_snapshot = $3
        WHERE booking_id = $1 AND inspiration_id = $2`, [id, item.originalId, item.kind === 'makeup_look' ? item.unitPrice : null]);
    }

    await client.query(`UPDATE studio_bookings SET status = 'pending_review', submitted_at = now(),
      availability_date_id = NULL, availability_slot_id = NULL,
      booking_date = $2::date, booked_start_time = $3::time, booked_end_time = $4::time,
      items = $5::jsonb, booking_total = $6, makeup_start_date = NULL, makeup_start_time = NULL,
      makeup_end_date = NULL, makeup_end_time = NULL WHERE id = $1`,
    [id, bookingDate, startTime, endTime, JSON.stringify(catalog.items), catalog.total]);
    await createStudioPaymentRecord(client, id, catalog.total);
    const booking = await loadBooking(client, id, customerId, true);
    await client.query('COMMIT');
    return booking;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
