import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { calculateStudioDeposit, toMinorUnits, fromMinorUnits, isWithinOutstandingStudioBalance } from '../utils/studio-booking-finance.js';
import { calculatePeakOverlappingRentalQuantity, calculateSharedServiceFinancialSummary, resolveSharedServicePaymentAmount } from '../utils/shared-service-finance.js';
import { getStudioDateAndTime } from '../utils/studioTime.js';
import { isSharedServiceDateUnavailable } from '../utils/shared-service-availability.js';
import type {
  CreateMakeupBookingInput, CreateRentalBookingInput, CreateSharedServiceBookingInput, CreateVideographyBookingInput,
  SharedServiceBooking, SharedServiceBookingItem, SharedServicePayment,
  SharedServicePaymentDecisionInput, SubmitSharedServiceTransferInput, UpdateSharedServiceBookingInput,
} from '../types/shared-service-booking.types.js';
import type { SharedServiceType } from '../types/shared-service.types.js';
import { createPendingReferralReward, grantEligibleReferralReward } from '../services/referral-rewards.service.js';
import { enqueueStudioCalendarSync } from './studio-integrations.repository.js';

type CreateInput = CreateSharedServiceBookingInput;
const MAX_BOOKING_TOTAL = 9_999_999_999.99;
function date(value: unknown): string { return String(value).slice(0, 10); }
function time(value: unknown): string { return String(value).slice(0, 5); }
function timestamp(value: unknown): string { return new Date(value as string | Date).toISOString(); }
function addMinutes(value: unknown, duration: number): string {
  const [hh, mm] = time(value).split(':').map(Number);
  const total = (hh ?? 0) * 60 + (mm ?? 0) + duration;
  if (total > 1439) throw AppError.badRequest('The requested service duration must fit within the selected date');
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
function minutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number); const [eh, em] = end.split(':').map(Number);
  return (eh ?? 0) * 60 + (em ?? 0) - (sh ?? 0) * 60 - (sm ?? 0);
}
function money(value: number): number { return fromMinorUnits(toMinorUnits(value)); }
async function priceSharedServiceBooking(client: PoolClient, service: Record<string, unknown>, quantity: number, duration: number,
  addons: Record<string, unknown>[]): Promise<{ items: SharedServiceBookingItem[]; total: number; initialDeposit: number }> {
  const unitPrice = Number(service['starting_price']);
  const items: SharedServiceBookingItem[] = [{ itemType: 'service', id: service['id'] as string,
    name: service['name'] as string, description: (service['description'] as string | null) ?? null,
    quantity, unitPrice, subtotal: money(unitPrice * quantity * duration) }];
  for (const addon of addons) {
    const price = Number(addon['price']);
    items.push({ itemType: 'addon', id: addon['id'] as string, name: addon['name'] as string,
      description: (addon['description'] as string | null) ?? null, quantity: 1, unitPrice: price, subtotal: price });
  }
  const total = money(items.reduce((sum, item) => sum + item.subtotal, 0));
  if (!Number.isFinite(total) || total > MAX_BOOKING_TOTAL) {
    throw AppError.badRequest('bookingTotal: Calculated amount exceeds the maximum supported value');
  }
  const depositSetting = await client.query("SELECT value FROM settings WHERE key = 'photography_deposit_percentage'");
  const percentage = Number((depositSetting.rows[0] as { value?: string } | undefined)?.value);
  if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) throw new AppError('Photography deposit percentage setting is missing or invalid');
  return { items, total, initialDeposit: calculateStudioDeposit(total, percentage) };
}
async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

const bookingSelect = `SELECT b.id, b.is_test, b.booking_reference, b.service_id, b.service_type, b.status,
    b.booking_date, b.start_time, b.end_time, b.number_of_people, b.duration_hours, b.rental_quantity,
    b.items, b.booking_total, b.initial_deposit_required, b.notes, b.location, b.special_requests,
    COALESCE(b.contact_name, customer.full_name) AS contact_name,
    COALESCE(b.contact_email, customer.email) AS contact_email,
    COALESCE(b.contact_phone, customer.phone) AS contact_phone, b.created_at, b.updated_at,
    s.name AS service_name, s.slug AS service_slug, s.images AS service_images,
    COALESCE((SELECT json_agg(json_build_object(
      'id', p.id, 'method', p.payment_method, 'reference', p.payment_reference, 'amount', p.amount,
      'actualAmount', p.actual_amount, 'paymentStatus', p.payment_status, 'receiptUrl', p.receipt_url,
      'receiptPublicId', p.receipt_public_id, 'authorizationUrl', p.authorization_url, 'accessCode', p.access_code,
      'paymentRejectionReason', p.payment_rejection_reason, 'submittedAt', p.submitted_at,
      'approvedAt', p.approved_at, 'reviewedBy', reviewer.full_name, 'reviewedAt', p.reviewed_at,
      'createdAt', p.created_at, 'updatedAt', p.updated_at
    ) ORDER BY p.created_at DESC) FROM service_booking_payments p
      LEFT JOIN profiles reviewer ON reviewer.id = p.reviewed_by WHERE p.booking_id = b.id), '[]'::json) AS payments
  FROM service_bookings b JOIN shared_services s
    ON s.id = b.service_id AND s.service_type = b.service_type
  JOIN profiles customer ON customer.id = b.customer_id`;

function mapBooking(row: Record<string, unknown>): SharedServiceBooking {
  const payments = ((row['payments'] as Record<string, unknown>[] | null) ?? []).map((p): SharedServicePayment => ({
    id: p['id'] as string, method: p['method'] as SharedServicePayment['method'],
    reference: p['reference'] as string, amount: Number(p['amount']),
    actualAmount: p['actualAmount'] == null ? null : Number(p['actualAmount']),
    paymentStatus: p['paymentStatus'] as SharedServicePayment['paymentStatus'],
    receiptUrl: (p['receiptUrl'] as string | null) ?? null, receiptPublicId: (p['receiptPublicId'] as string | null) ?? null,
    authorizationUrl: (p['authorizationUrl'] as string | null) ?? null, accessCode: (p['accessCode'] as string | null) ?? null,
    paymentRejectionReason: (p['paymentRejectionReason'] as string | null) ?? null,
    submittedAt: p['submittedAt'] ? timestamp(p['submittedAt']) : null,
    approvedAt: p['approvedAt'] ? timestamp(p['approvedAt']) : null,
    reviewedBy: (p['reviewedBy'] as string | null) ?? null,
    reviewedAt: p['reviewedAt'] ? timestamp(p['reviewedAt']) : null,
    createdAt: timestamp(p['createdAt']), updatedAt: timestamp(p['updatedAt']),
  }));
  const total = Number(row['booking_total']);
  const financialSummary = calculateSharedServiceFinancialSummary(total, Number(row['initial_deposit_required']), payments);
  return {
    id: row['id'] as string, isTest: Boolean(row['is_test']), bookingReference: row['booking_reference'] as string,
    type: row['service_type'] as SharedServiceType, serviceId: row['service_id'] as string,
    name: row['contact_name'] as string, email: row['contact_email'] as string,
    phone: (row['contact_phone'] as string | null) ?? null,
    location: (row['location'] as string | null) ?? null,
    specialRequests: (row['special_requests'] as string | null) ?? null,
    service: { name: row['service_name'] as string, slug: row['service_slug'] as string,
      images: Array.isArray(row['service_images']) ? row['service_images'] as string[] : [] },
    status: row['status'] as SharedServiceBooking['status'], bookingDate: date(row['booking_date']),
    startTime: time(row['start_time']), endTime: time(row['end_time']),
    numberOfPeople: row['number_of_people'] == null ? null : Number(row['number_of_people']),
    durationHours: row['duration_hours'] == null ? null : Number(row['duration_hours']),
    rentalQuantity: row['rental_quantity'] == null ? null : Number(row['rental_quantity']),
    items: ((row['items'] as SharedServiceBookingItem[] | null) ?? []), total,
    notes: (row['notes'] as string | null) ?? null, payments, financialSummary,
    createdAt: timestamp(row['created_at']), updatedAt: timestamp(row['updated_at']),
  };
}
async function loadBooking(client: PoolClient | typeof pool, id: string, customerId?: string, type?: SharedServiceType, includeTest = false): Promise<SharedServiceBooking | null> {
  const values: unknown[] = [id]; const clauses = ['b.id = $1'];
  if (customerId) { values.push(customerId); clauses.push(`b.customer_id = $${values.length}`); }
  if (type) { values.push(type); clauses.push(`b.service_type = $${values.length}`); }
  if (!includeTest) clauses.push('b.is_test = false');
  const result = await client.query(`${bookingSelect} WHERE ${clauses.join(' AND ')}`, values);
  return result.rows[0] ? mapBooking(result.rows[0] as Record<string, unknown>) : null;
}

export async function createSharedServiceBooking(type: SharedServiceType, customerId: string, input: CreateInput): Promise<SharedServiceBooking | null> {
  return transaction(async (client) => {
    const serviceResult = await client.query(`SELECT id, name, slug, description, starting_price, duration_minutes, available_quantity, images
      FROM shared_services WHERE id = $1 AND service_type = $2 AND is_active = true FOR UPDATE`, [input.serviceId, type]);
    const service = serviceResult.rows[0] as Record<string, unknown> | undefined;
    if (!service) throw AppError.badRequest('Selected service is inactive or does not belong to this service type');
    if (service['starting_price'] == null) throw AppError.conflict('The selected service does not have a configured price');

    const slotResult = input.availabilitySlotId ? await client.query(`SELECT a.id AS slot_id, a.availability_date_id, a.availability_date,
        a.start_time, a.end_time, a.capacity, a.is_open AS slot_is_open, d.is_open AS date_is_open
      FROM shared_service_availability_slots a JOIN shared_service_availability_dates d
        ON d.id = a.availability_date_id AND d.service_id = a.service_id AND d.service_type = a.service_type
      WHERE a.id = $1 AND a.service_id = $2 AND a.service_type = $3
      FOR UPDATE OF a, d`, [input.availabilitySlotId, input.serviceId, type]) : { rows: [] };
    const slot = slotResult.rows[0] as Record<string, unknown> | undefined;
    if (input.availabilitySlotId && (!slot || !slot['slot_is_open'] || !slot['date_is_open'])) {
      throw AppError.conflict('Selected availability is closed or does not belong to this service');
    }
    const rental = type === 'rentals' ? input as CreateRentalBookingInput : null;
    const bookingDate = input.bookingDate;
    const startTime = input.startTime;
    if (slot && date(slot['availability_date']) !== bookingDate) throw AppError.badRequest('bookingDate must match the selected availability date');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 1701))', [`${type}:${input.serviceId}:${bookingDate}`]);

    const dateResult = await client.query(`SELECT id, is_open FROM shared_service_availability_dates
      WHERE service_id = $1 AND service_type = $2 AND availability_date = $3::date FOR SHARE`, [input.serviceId, type, bookingDate]);
    const dateIsOpen = (dateResult.rows[0] as { is_open: boolean } | undefined)?.is_open;
    if (isSharedServiceDateUnavailable(dateIsOpen)) {
      throw AppError.conflict('The selected date is blocked for this service');
    }
    const availabilityDateId = (dateResult.rows[0] as { id: string } | undefined)?.id ?? null;
    const studioNow = getStudioDateAndTime();
    if (bookingDate < studioNow.date || (bookingDate === studioNow.date && startTime <= studioNow.time)) {
      throw AppError.conflict('The selected date and time have passed');
    }

    let endTime: string; let numberOfPeople: number | null = null;
    let durationHours: number | null = null; let rentalQuantity: number | null = null;
    let quantity: number; let duration = 1;
    if (type === 'makeup') {
      numberOfPeople = (input as CreateMakeupBookingInput).numberOfPeople;
      const durationMinutes = Number(service['duration_minutes']);
      if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) throw AppError.conflict('Makeup service must have a configured duration');
      endTime = addMinutes(startTime, durationMinutes * numberOfPeople);
      quantity = numberOfPeople;
      if (slot && (startTime < time(slot['start_time']) || endTime > time(slot['end_time']))) throw AppError.badRequest('Selected Makeup service does not fit in this availability slot');
    } else if (type === 'videography') {
      durationHours = (input as CreateVideographyBookingInput).durationHours;
      endTime = addMinutes(startTime, durationHours * 60);
      quantity = durationHours;
      if (slot && (startTime < time(slot['start_time']) || endTime > time(slot['end_time']))) throw AppError.badRequest('Selected Videography duration does not fit in this availability slot');
    } else {
      endTime = rental!.endTime; rentalQuantity = rental!.rentalQuantity;
      if (slot && (startTime < time(slot['start_time']) || endTime > time(slot['end_time']))) throw AppError.badRequest('Rental time must fit inside the selected availability slot');
      duration = minutesBetween(startTime, endTime) / 60; quantity = rentalQuantity;
      if (duration <= 0) throw AppError.badRequest('Rental duration must be positive');
      if (rental!.durationHours !== undefined && Math.abs(rental!.durationHours - duration) > 1e-7) {
        throw AppError.badRequest('durationHours must match the selected rental time range');
      }
      const inventory = Number(service['available_quantity']);
      if (rentalQuantity > inventory) throw AppError.badRequest('Rental quantity exceeds available inventory');
    }
    if (endTime <= startTime) throw AppError.badRequest('endTime must be later than startTime');

    const overlapResult = type === 'rentals'
      ? await client.query(`SELECT start_time, end_time, rental_quantity FROM service_bookings
          WHERE is_test = false AND service_id = $1 AND service_type = $2 AND booking_date = $3::date
            AND status <> 'cancelled' AND start_time < $5::time AND end_time > $4::time`,
        [input.serviceId, type, bookingDate, startTime, endTime])
      : await client.query(`SELECT COUNT(*)::int AS count FROM service_bookings
          WHERE is_test = false AND service_id = $1 AND service_type = $2 AND booking_date = $3::date
            AND status <> 'cancelled' AND start_time < $5::time AND end_time > $4::time`,
        [input.serviceId, type, bookingDate, startTime, endTime]);
    if (type === 'rentals') {
      const used = calculatePeakOverlappingRentalQuantity(
        overlapResult.rows.map((row) => ({ startTime: time(row['start_time']), endTime: time(row['end_time']), quantity: Number(row['rental_quantity']) })),
        startTime, endTime,
      );
      if (used + rentalQuantity! > Number(service['available_quantity'])) throw AppError.conflict('Rental quantity is no longer available for the selected time range');
    } else {
      const used = Number((overlapResult.rows[0] as { count: number }).count);
      const capacityResult = slot ? null : await client.query(`SELECT MIN(capacity)::int AS capacity
        FROM shared_service_availability_slots WHERE service_id = $1 AND service_type = $2
          AND availability_date = $3::date AND is_open = true
          AND start_time <= $4::time AND end_time >= $5::time`, [input.serviceId, type, bookingDate, startTime, endTime]);
      // Slot capacity defaults to one in the existing schema; use it when no explicit slot was selected/configured.
      const capacity = slot ? Number(slot['capacity']) : Number((capacityResult?.rows[0] as { capacity: number | null })?.capacity ?? 1);
      if (used >= capacity) throw AppError.conflict('Selected appointment time is no longer available');
    }

    const addonIds = [...new Set(input.addonIds ?? [])];
    const addonsResult = addonIds.length ? await client.query(`SELECT id, name, description, price FROM shared_service_addons
      WHERE id = ANY($1::uuid[]) AND service_id = $2 AND service_type = $3 AND is_active = true ORDER BY id FOR SHARE`,
    [addonIds, input.serviceId, type]) : { rows: [] };
    if (addonsResult.rows.length !== addonIds.length) throw AppError.badRequest('One or more add-ons are inactive or do not belong to this service');

    const priced = await priceSharedServiceBooking(client, service, quantity, duration,
      addonsResult.rows as Record<string, unknown>[]);
    const profileResult = await client.query('SELECT full_name, email, phone FROM profiles WHERE id = $1', [customerId]);
    const profile = profileResult.rows[0] as { full_name: string; email: string; phone: string | null } | undefined;
    if (!profile) throw AppError.notFound('Customer profile not found');
    const id = randomUUID(); const reference = `ALEVA-SERVICE-${id.replaceAll('-', '').toUpperCase()}`;
    const inserted = await client.query(`INSERT INTO service_bookings (
        id, booking_reference, customer_id, service_id, service_type, is_test, availability_date_id, availability_slot_id,
        booking_date, start_time, end_time, number_of_people, duration_hours, rental_quantity,
        items, booking_total, initial_deposit_required, notes, contact_name, contact_email, contact_phone, location, special_requests
      ) VALUES ($1,$2,$3,$4,$5,$23,$6,$7,$8::date,$9::time,$10::time,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19,$20,$21,$22)
      RETURNING id`, [id, reference, customerId, input.serviceId, type, availabilityDateId,
      input.availabilitySlotId ?? null,
      bookingDate, startTime, endTime, numberOfPeople, durationHours, rentalQuantity, JSON.stringify(priced.items), priced.total,
      priced.initialDeposit, input.notes ?? null, input.name ?? profile.full_name, input.email ?? profile.email,
      input.phone ?? profile.phone, input.location ?? null, input.specialRequests ?? null, input.isTest ?? false]);
    if (!inserted.rows[0]) throw new AppError('Could not create service booking');
    await createPendingReferralReward(client,'shared_service',id);
    return loadBooking(client, id, customerId, type, true);
  });
}

export async function updateCustomerSharedServiceBooking(type: SharedServiceType, bookingId: string, customerId: string,
  input: UpdateSharedServiceBookingInput): Promise<SharedServiceBooking | null> {
  return transaction(async (client) => {
    const currentResult = await client.query(`SELECT b.service_id, b.status, b.booking_date, b.start_time, b.end_time,
        b.number_of_people, b.duration_hours, b.rental_quantity, b.availability_slot_id, b.notes,
        b.items, b.contact_name, b.contact_email, b.contact_phone, b.location, b.special_requests, s.starting_price
      FROM service_bookings b JOIN shared_services s ON s.id = b.service_id AND s.service_type = b.service_type
      WHERE b.id = $1 AND b.customer_id = $2 AND b.service_type = $3 AND b.is_test = false FOR UPDATE OF b`, [bookingId, customerId, type]);
    const current = currentResult.rows[0] as Record<string, unknown> | undefined;
    if (!current) return null;
    if (current['status'] !== 'pending_review') throw AppError.conflict('Only pending service bookings can be edited');
    const paymentResult = await client.query(`SELECT payment_status FROM service_booking_payments
      WHERE booking_id = $1 AND payment_status = 'paid' FOR UPDATE`, [bookingId]);
    if (paymentResult.rows.some((row) => (row as { payment_status: string }).payment_status === 'paid')) {
      throw AppError.conflict('A paid service booking cannot be edited');
    }

    const bookingDate = input.bookingDate ?? date(current['booking_date']);
    const startTime = input.startTime ?? time(current['start_time']);
    const serviceId = input.serviceId ?? current['service_id'] as string;
    const serviceChanged = serviceId !== current['service_id'];
    const dateChanged = bookingDate !== date(current['booking_date']);
    const availabilitySlotId = input.availabilitySlotId === undefined
      ? serviceChanged || dateChanged ? null : current['availability_slot_id'] as string | null : input.availabilitySlotId;
    const serviceResult = await client.query(`SELECT id, name, description, starting_price, duration_minutes, available_quantity
      FROM shared_services WHERE id = $1 AND service_type = $2 AND is_active = true FOR UPDATE`, [serviceId, type]);
    const service = serviceResult.rows[0] as Record<string, unknown> | undefined;
    if (!service) throw AppError.badRequest('Selected service is inactive or does not belong to this service type');
    if (service['starting_price'] == null) throw AppError.conflict('The selected service does not have a configured price');

    const slotResult = availabilitySlotId ? await client.query(`SELECT a.availability_date, a.start_time, a.end_time, a.capacity,
        a.is_open AS slot_is_open, d.is_open AS date_is_open
      FROM shared_service_availability_slots a JOIN shared_service_availability_dates d
        ON d.id = a.availability_date_id AND d.service_id = a.service_id AND d.service_type = a.service_type
      WHERE a.id = $1 AND a.service_id = $2 AND a.service_type = $3 FOR UPDATE OF a, d`, [availabilitySlotId, serviceId, type]) : { rows: [] };
    const slot = slotResult.rows[0] as Record<string, unknown> | undefined;
    if (availabilitySlotId && (!slot || !slot['slot_is_open'] || !slot['date_is_open'])) {
      throw AppError.conflict('Selected availability is closed or does not belong to this service');
    }
    if (slot && date(slot['availability_date']) !== bookingDate) throw AppError.badRequest('bookingDate must match the selected availability date');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 1701))', [`${type}:${serviceId}:${bookingDate}`]);
    const dateResult = await client.query(`SELECT id, is_open FROM shared_service_availability_dates
      WHERE service_id = $1 AND service_type = $2 AND availability_date = $3::date FOR SHARE`, [serviceId, type, bookingDate]);
    const dateIsOpen = (dateResult.rows[0] as { is_open: boolean } | undefined)?.is_open;
    if (isSharedServiceDateUnavailable(dateIsOpen)) throw AppError.conflict('The selected date is blocked for this service');
    const availabilityDateId = (dateResult.rows[0] as { id: string } | undefined)?.id ?? null;
    const studioNow = getStudioDateAndTime();
    if (bookingDate < studioNow.date || (bookingDate === studioNow.date && startTime <= studioNow.time)) {
      throw AppError.conflict('The selected date and time have passed');
    }

    let endTime: string; let numberOfPeople: number | null = null; let durationHours: number | null = null;
    let rentalQuantity: number | null = null; let quantity: number; let duration = 1;
    if (type === 'makeup') {
      numberOfPeople = (input as { numberOfPeople?: number }).numberOfPeople ?? Number(current['number_of_people']);
      const durationMinutes = Number(service['duration_minutes']);
      if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) throw AppError.conflict('Makeup service must have a configured duration');
      endTime = addMinutes(startTime, durationMinutes * numberOfPeople); quantity = numberOfPeople;
      if (slot && (startTime < time(slot['start_time']) || endTime > time(slot['end_time']))) throw AppError.badRequest('Selected Makeup service does not fit in this availability slot');
    } else if (type === 'videography') {
      durationHours = (input as { durationHours?: number }).durationHours ?? Number(current['duration_hours']);
      endTime = addMinutes(startTime, durationHours * 60); quantity = durationHours;
      if (slot && (startTime < time(slot['start_time']) || endTime > time(slot['end_time']))) throw AppError.badRequest('Selected Videography duration does not fit in this availability slot');
    } else {
      const rental = input as { endTime?: string; rentalQuantity?: number; durationHours?: number };
      endTime = rental.endTime ?? time(current['end_time']); rentalQuantity = rental.rentalQuantity ?? Number(current['rental_quantity']);
      if (slot && (startTime < time(slot['start_time']) || endTime > time(slot['end_time']))) throw AppError.badRequest('Rental time must fit inside the selected availability slot');
      duration = minutesBetween(startTime, endTime) / 60; quantity = rentalQuantity;
      if (duration <= 0) throw AppError.badRequest('Rental duration must be positive');
      if (rental.durationHours !== undefined && Math.abs(rental.durationHours - duration) > 1e-7) throw AppError.badRequest('durationHours must match the selected rental time range');
      if (rentalQuantity > Number(service['available_quantity'])) throw AppError.badRequest('Rental quantity exceeds available inventory');
    }
    if (endTime <= startTime) throw AppError.badRequest('endTime must be later than startTime');

    const overlapResult = type === 'rentals'
      ? await client.query(`SELECT start_time, end_time, rental_quantity FROM service_bookings
          WHERE is_test = false AND service_id = $1 AND service_type = $2 AND booking_date = $3::date AND id <> $6
            AND status <> 'cancelled' AND start_time < $5::time AND end_time > $4::time`,
        [serviceId, type, bookingDate, startTime, endTime, bookingId])
      : await client.query(`SELECT COUNT(*)::int AS count FROM service_bookings
          WHERE is_test = false AND service_id = $1 AND service_type = $2 AND booking_date = $3::date AND id <> $6
            AND status <> 'cancelled' AND start_time < $5::time AND end_time > $4::time`,
        [serviceId, type, bookingDate, startTime, endTime, bookingId]);
    if (type === 'rentals') {
      const used = calculatePeakOverlappingRentalQuantity(overlapResult.rows.map((row) => ({
        startTime: time(row['start_time']), endTime: time(row['end_time']), quantity: Number(row['rental_quantity']),
      })), startTime, endTime);
      if (used + rentalQuantity! > Number(service['available_quantity'])) throw AppError.conflict('Rental quantity is no longer available for the selected time range');
    } else {
      const used = Number((overlapResult.rows[0] as { count: number }).count);
      const capacityResult = slot ? null : await client.query(`SELECT MIN(capacity)::int AS capacity
        FROM shared_service_availability_slots WHERE service_id = $1 AND service_type = $2
          AND availability_date = $3::date AND is_open = true AND start_time <= $4::time AND end_time >= $5::time`,
      [serviceId, type, bookingDate, startTime, endTime]);
      const capacity = slot ? Number(slot['capacity']) : Number((capacityResult?.rows[0] as { capacity: number | null })?.capacity ?? 1);
      if (used >= capacity) throw AppError.conflict('Selected appointment time is no longer available');
    }

    const existingItems = (current['items'] as SharedServiceBookingItem[] | null) ?? [];
    const existingAddonIds = existingItems.filter((item) => item.itemType === 'addon').map((item) => item.id);
    const addonIds = [...new Set(input.addonIds ?? existingAddonIds)];
    const addonsResult = addonIds.length ? await client.query(`SELECT id, name, description, price FROM shared_service_addons
      WHERE id = ANY($1::uuid[]) AND service_id = $2 AND service_type = $3 AND is_active = true ORDER BY id FOR SHARE`,
    [addonIds, serviceId, type]) : { rows: [] };
    if (addonsResult.rows.length !== addonIds.length) throw AppError.badRequest('One or more add-ons are inactive or do not belong to this service');
    const priced = await priceSharedServiceBooking(client, service, quantity, duration,
      addonsResult.rows as Record<string, unknown>[]);
    await client.query(`UPDATE service_bookings SET service_id = $2, availability_date_id = $3, availability_slot_id = $4,
      booking_date = $5::date, start_time = $6::time, end_time = $7::time, number_of_people = $8,
      duration_hours = $9, rental_quantity = $10, items = $11::jsonb, booking_total = $12,
      initial_deposit_required = $13, notes = $14, contact_name = $15, contact_email = $16,
      contact_phone = $17, location = $18, special_requests = $19 WHERE id = $1`, [bookingId, serviceId, availabilityDateId,
      availabilitySlotId, bookingDate, startTime, endTime, numberOfPeople, durationHours, rentalQuantity,
      JSON.stringify(priced.items), priced.total, priced.initialDeposit, input.notes === undefined ? current['notes'] : input.notes,
      input.name === undefined ? current['contact_name'] : input.name,
      input.email === undefined ? current['contact_email'] : input.email,
      input.phone === undefined ? current['contact_phone'] : input.phone,
      input.location === undefined ? current['location'] : input.location,
      input.specialRequests === undefined ? current['special_requests'] : input.specialRequests]);
    return loadBooking(client, bookingId, customerId, type, false);
  });
}

export async function listCustomerSharedServiceBookings(customerId: string, type: SharedServiceType): Promise<SharedServiceBooking[]> {
  const result = await pool.query(`SELECT b.id FROM service_bookings b WHERE b.is_test = false AND b.customer_id = $1 AND b.service_type = $2
    ORDER BY b.created_at DESC`, [customerId, type]);
  const rows = await Promise.all((result.rows as { id: string }[]).map((row) => loadBooking(pool, row.id, customerId, type)));
  return rows.filter((row): row is SharedServiceBooking => row !== null);
}
export async function findCustomerSharedServiceBooking(customerId: string, type: SharedServiceType, id: string): Promise<SharedServiceBooking | null> {
  return loadBooking(pool, id, customerId, type, false);
}
export async function listAdminSharedServiceBookings(type: SharedServiceType, includeTest = false): Promise<SharedServiceBooking[]> {
  const result = await pool.query(`SELECT id FROM service_bookings WHERE service_type = $1 ${includeTest ? '' : 'AND is_test = false'} ORDER BY created_at DESC`, [type]);
  const rows = await Promise.all((result.rows as { id: string }[]).map((row) => loadBooking(pool, row.id, undefined, type, includeTest)));
  return rows.filter((row): row is SharedServiceBooking => row !== null);
}
export async function findAdminSharedServiceBooking(type: SharedServiceType, id: string, includeTest = false): Promise<SharedServiceBooking | null> {
  return loadBooking(pool, id, undefined, type, includeTest);
}

export interface SharedServicePaymentAttempt { id: string; reference: string; amount: number; customerEmail: string }
async function createAttempt(client: PoolClient, type: SharedServiceType, bookingId: string, customerId: string,
  method: 'bank_transfer' | 'paystack', requestedAmount: number | undefined,
  state: 'initializing' | 'pending_approval', receipt?: { receiptUrl: string; receiptPublicId: string }): Promise<SharedServicePaymentAttempt | null> {
  const bookingResult = await client.query(`SELECT b.id, b.booking_total, b.initial_deposit_required, p.email
    FROM service_bookings b JOIN profiles p ON p.id = b.customer_id
    WHERE b.id = $1 AND b.customer_id = $2 AND b.service_type = $3 AND b.status <> 'cancelled' FOR UPDATE OF b`, [bookingId, customerId, type]);
  const booking = bookingResult.rows[0] as Record<string, unknown> | undefined;
  if (!booking) return null;
  const paymentsResult = await client.query(`SELECT id, amount, actual_amount, payment_status FROM service_booking_payments
    WHERE booking_id = $1 ORDER BY created_at FOR UPDATE`, [bookingId]);
  const payments = paymentsResult.rows as Array<{ id: string; amount: string | number; actual_amount: string | number | null; payment_status: string }>;
  const approved = payments.filter((payment) => payment.payment_status === 'paid').map((payment) => ({
    amount: Number(payment.amount), actualAmount: payment.actual_amount == null ? null : Number(payment.actual_amount), paymentStatus: payment.payment_status,
  }));
  const summary = calculateSharedServiceFinancialSummary(Number(booking['booking_total']), Number(booking['initial_deposit_required']), approved);
  if (summary.totalOutstanding <= 0) throw AppError.conflict('Service booking is fully paid');
  const firstPayment = approved.length === 0;
  const amount = requestedAmount ?? (method === 'paystack'
    ? summary.totalOutstanding
    : resolveSharedServicePaymentAmount(undefined, firstPayment, summary));
  if (!Number.isFinite(amount) || amount <= 0) throw AppError.badRequest('Payment amount must be greater than zero');
  if (firstPayment && toMinorUnits(amount) < toMinorUnits(summary.initialDepositRequired)) {
    throw AppError.badRequest('The initial payment must be at least the configured initial deposit');
  }
  if (!isWithinOutstandingStudioBalance(amount, summary.totalOutstanding)) throw AppError.badRequest('Payment amount exceeds the outstanding booking balance');
  const id = randomUUID(); const reference = `ALEVA-SERVICE-PAY-${id.replaceAll('-', '').toUpperCase()}`;
  await client.query(`INSERT INTO service_booking_payments
    (id, booking_id, payment_method, payment_reference, amount, payment_status, receipt_url, receipt_public_id, submitted_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $6::varchar(20) = 'pending_approval' THEN now() ELSE NULL END)`,
  [id, bookingId, method, reference, amount, state, receipt?.receiptUrl ?? null, receipt?.receiptPublicId ?? null]);
  return { id, reference, amount, customerEmail: booking['email'] as string };
}
export async function createSharedServiceTransferPayment(type: SharedServiceType, bookingId: string, customerId: string,
  input: SubmitSharedServiceTransferInput): Promise<SharedServiceBooking | null> {
  return transaction(async (client) => {
    const payment = await createAttempt(client, type, bookingId, customerId, 'bank_transfer', input.amount, 'pending_approval', input);
    if (!payment) return null;
    return loadBooking(client, bookingId, customerId, type, false);
  });
}
export async function createSharedServicePaystackPaymentAttempt(type: SharedServiceType, bookingId: string, customerId: string, amount?: number): Promise<SharedServicePaymentAttempt | null> {
  return transaction(async (client) => {
    const booking = await client.query("SELECT id, status FROM service_bookings WHERE id = $1 AND customer_id = $2 AND service_type = $3 FOR UPDATE", [bookingId, customerId, type]);
    if (!booking.rows[0]) return null;
    if ((booking.rows[0] as { status: string }).status === 'cancelled') throw AppError.conflict('Cancelled service bookings cannot accept payments');
    const existing = await client.query(`SELECT p.id, p.payment_reference, p.amount, pr.email
      FROM service_booking_payments p JOIN service_bookings b ON b.id = p.booking_id JOIN profiles pr ON pr.id = b.customer_id
      WHERE p.booking_id = $1 AND p.payment_method = 'paystack' AND p.payment_status = 'initializing' FOR UPDATE OF p`, [bookingId]);
    const attempt = existing.rows[0] as { id: string; payment_reference: string; amount: number; email: string } | undefined;
    if (attempt) {
      if (amount !== undefined && toMinorUnits(amount) !== toMinorUnits(Number(attempt.amount))) throw AppError.conflict('A Paystack payment for a different amount is already initializing');
      return { id: attempt.id, reference: attempt.payment_reference, amount: Number(attempt.amount), customerEmail: attempt.email };
    }
    return createAttempt(client, type, bookingId, customerId, 'paystack', amount, 'initializing');
  });
}
export async function saveSharedServicePaystackInitialization(paymentId: string, details: { authorizationUrl: string; accessCode: string }): Promise<void> {
  await pool.query(`UPDATE service_booking_payments SET payment_status = 'pending', authorization_url = $2,
    access_code = $3, submitted_at = COALESCE(submitted_at, now()) WHERE id = $1 AND payment_method = 'paystack' AND payment_status = 'initializing'`,
  [paymentId, details.authorizationUrl, details.accessCode]);
}

export async function findSharedServicePaystackPaymentByReference(reference: string): Promise<{
  id: string; bookingId: string; type: SharedServiceType; amount: number; status: SharedServicePayment['paymentStatus']; isTest: boolean;
} | null> {
  const result = await pool.query(`SELECT p.id, p.booking_id, b.service_type, b.is_test, p.amount, p.payment_status
    FROM service_booking_payments p JOIN service_bookings b ON b.id = p.booking_id
    WHERE p.payment_reference = $1 AND p.payment_method = 'paystack'`, [reference]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? {
    id: row['id'] as string, bookingId: row['booking_id'] as string,
    type: row['service_type'] as SharedServiceType, amount: Number(row['amount']),
    status: row['payment_status'] as SharedServicePayment['paymentStatus'],
    isTest: Boolean(row['is_test']),
  } : null;
}
export async function completeSharedServicePaystackPayment(reference: string, outcome: 'paid' | 'failed', verifiedAmount?: number, verifiedFeeAmount?: number): Promise<{
  id: string; bookingId: string; status: SharedServicePayment['paymentStatus'];
}> {
  return transaction(async (client) => {
    const lookup = await client.query(`SELECT p.id, p.booking_id FROM service_booking_payments p
      WHERE p.payment_reference = $1 AND p.payment_method = 'paystack'`, [reference]);
    const found = lookup.rows[0] as { id: string; booking_id: string } | undefined;
    if (!found) throw AppError.notFound('Service payment reference not found');
    await client.query('SELECT id FROM service_bookings WHERE id = $1 FOR UPDATE', [found.booking_id]);
    const locked = await client.query('SELECT id, booking_id, payment_status FROM service_booking_payments WHERE id = $1 FOR UPDATE', [found.id]);
    const payment = locked.rows[0] as { id: string; booking_id: string; payment_status: SharedServicePayment['paymentStatus'] };
    if (payment.payment_status === 'paid') return { id: payment.id, bookingId: payment.booking_id, status: 'paid' };
    if (outcome === 'paid') {
      if (!Number.isFinite(verifiedAmount) || (verifiedAmount ?? 0) <= 0) throw AppError.badRequest('Verified Paystack amount is required');
      const expected = await client.query('SELECT amount FROM service_booking_payments WHERE id = $1', [payment.id]);
      if (toMinorUnits(Number((expected.rows[0] as { amount: number }).amount)) !== toMinorUnits(verifiedAmount!)) {
        throw AppError.badRequest('Verified Paystack amount does not match the initiated amount');
      }
      await client.query(`UPDATE service_booking_payments SET payment_status = 'paid', actual_amount = $2, paystack_fee_amount = $3,
        approved_at = COALESCE(approved_at, now()), submitted_at = COALESCE(submitted_at, now())
        WHERE id = $1 AND payment_status IN ('initializing', 'pending', 'failed')`, [payment.id, verifiedAmount, verifiedFeeAmount ?? null]);
    } else {
      await client.query(`UPDATE service_booking_payments SET payment_status = 'failed'
        WHERE id = $1 AND payment_status IN ('initializing', 'pending')`, [payment.id]);
    }
    const current = await client.query('SELECT payment_status FROM service_booking_payments WHERE id = $1', [payment.id]);
    if ((current.rows[0] as { payment_status: SharedServicePayment['paymentStatus'] }).payment_status==='paid') {
      await grantEligibleReferralReward(client,'shared_service',payment.booking_id);
      const bookingType = await client.query('SELECT service_type FROM service_bookings WHERE id = $1', [payment.booking_id]);
      await enqueueStudioCalendarSync(client, payment.booking_id, 'create',
        (bookingType.rows[0] as { service_type: SharedServiceType }).service_type);
    }
    return { id: payment.id, bookingId: payment.booking_id,
      status: (current.rows[0] as { payment_status: SharedServicePayment['paymentStatus'] }).payment_status };
  });
}

export async function decideAdminSharedServicePayment(type: SharedServiceType, bookingId: string, paymentId: string,
  reviewerId: string, decision: SharedServicePaymentDecisionInput): Promise<SharedServiceBooking | null> {
  return transaction(async (client) => {
    const booking = await client.query('SELECT id FROM service_bookings WHERE id = $1 AND service_type = $2 FOR UPDATE', [bookingId, type]);
    if (!booking.rows[0]) return null;
    const paymentResult = await client.query(`SELECT id, payment_method, payment_status FROM service_booking_payments
      WHERE id = $1 AND booking_id = $2 FOR UPDATE`, [paymentId, bookingId]);
    const payment = paymentResult.rows[0] as { id: string; payment_method: string; payment_status: string } | undefined;
    if (!payment || payment.payment_method !== 'bank_transfer' || payment.payment_status !== 'pending_approval') {
      throw AppError.conflict('Pending bank transfer payment is not available for review');
    }
    if (decision.paymentStatus === 'paid') {
      await client.query(`UPDATE service_booking_payments SET payment_status = 'paid', actual_amount = $2,
        reviewed_by = $3, reviewed_at = now(), approved_at = now(), payment_rejection_reason = NULL
        WHERE id = $1 AND payment_status = 'pending_approval'`, [paymentId, decision.actualAmount, reviewerId]);
      await grantEligibleReferralReward(client,'shared_service',bookingId);
      await enqueueStudioCalendarSync(client, bookingId, 'create', type);
    } else {
      await client.query(`UPDATE service_booking_payments SET payment_status = 'rejected', actual_amount = NULL,
        reviewed_by = $2, reviewed_at = now(), approved_at = NULL, payment_rejection_reason = $3
        WHERE id = $1 AND payment_status = 'pending_approval'`, [paymentId, reviewerId, decision.paymentRejectionReason]);
    }
    return loadBooking(client, bookingId, undefined, type, false);
  });
}

export async function updateAdminSharedServiceBookingStatus(type: SharedServiceType, bookingId: string,
  status: SharedServiceBooking['status']): Promise<SharedServiceBooking | null> {
  return transaction(async client=>{const result=await client.query('UPDATE service_bookings SET status=$3 WHERE id=$1 AND service_type=$2 RETURNING id',[bookingId,type,status]);
    if(!result.rows[0])return null;
    if(status==='completed')await grantEligibleReferralReward(client,'shared_service',bookingId);
    if(status==='cancelled')await client.query("UPDATE referral_rewards SET status='revoked',revocation_reason='Booking cancelled before qualification' WHERE shared_service_booking_id=$1 AND status='pending'",[bookingId]);
    return loadBooking(client,bookingId,undefined,type,false);});
}
