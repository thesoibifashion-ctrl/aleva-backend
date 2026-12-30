import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { getStudioDateAndTime } from '../utils/studioTime.js';
import { getStudioScheduleSettings } from '../services/studio-settings.service.js';
import { isStudioBookingWithinHours, timeToMinutes } from '../utils/studio-operating-hours.js';
import {
  calculateStudioBookingFinancialSummary, calculateStudioDeposit,
  isValidInitialStudioPaymentAmount, isWithinOutstandingStudioBalance,
} from '../utils/studio-booking-finance.js';
import { allocateStudioPayment } from '../utils/studio-booking-finance.js';
import { assertStudioMoodSelection } from '../utils/studio-mood-selection.js';
import { countBookingsOverlappingHour, findAvailabilityBlock, lockAvailabilityDate } from './studio-availability.repository.js';
import type {
  AdminStudioBookingFilters, CreateDirectStudioBookingInput, StudioBooking,
  StudioBookingItem, StudioBookingPayment, StudioBookingPaymentDecisionInput, SubmitStudioBookingPaymentProofInput,
  SubmittedStudioBookingStatus, UpdateStudioBookingDraftInput, UpdateSubmittedStudioBookingInput,
} from '../types/studio-booking.types.js';
import { createPendingReferralReward, grantEligibleReferralReward } from '../services/referral-rewards.service.js';
import { enqueueStudioCalendarSync } from './studio-integrations.repository.js';

async function getPhotographyDepositPercentage(client: PoolClient): Promise<number> {
  const result = await client.query("SELECT value FROM settings WHERE key = 'photography_deposit_percentage'");
  const percentage = Number((result.rows[0] as { value?: string } | undefined)?.value);
  if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) throw new AppError('Photography deposit percentage setting is missing or invalid');
  return percentage;
}

async function getAdditionalPhotoRate(client: PoolClient): Promise<number> {
  const result = await client.query("SELECT value FROM settings WHERE key = 'additionalPhotoRate'");
  const raw = (result.rows[0] as { value?: string | null } | undefined)?.value;
  if (raw === null || raw === undefined || raw.trim() === '') throw new AppError('Additional photo rate setting is missing or invalid');
  const rate = Number(raw);
  if (!Number.isFinite(rate) || rate < 0) throw new AppError('Additional photo rate setting is missing or invalid');
  return rate;
}

const bookingSelect = `SELECT b.id, b.is_test, b.booking_reference, b.status, b.submitted_at, b.customer_id,
  b.service_id, b.availability_date_id, b.availability_slot_id, b.booking_date,
  b.booked_start_time, b.booked_end_time, b.preferred_location,
  b.number_of_people, b.special_requests, b.additional_notes, b.items, b.booking_total,
  b.pricing_option_id, b.pricing_package_id, b.pricing_addon_ids,
  b.shoot_cost_snapshot, b.initial_deposit_required, b.included_photo_allowance_snapshot,
  b.additional_photo_count, b.additional_photo_rate_snapshot, b.additional_photo_charges,
  (SELECT pp.included_soft_copy_count FROM studio_pricing_packages pp WHERE pp.id = b.pricing_package_id) AS package_included_photo_count,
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
  COALESCE((SELECT json_agg(json_build_object(
    'id', m.id, 'name', m.name, 'slug', m.slug, 'description', m.description,
    'imageUrl', m.image_url, 'additionalPrice', sm.additional_price
  ) ORDER BY m.name)
    FROM studio_booking_moods bm JOIN studio_moods m ON m.id = bm.mood_id
    LEFT JOIN studio_service_moods sm ON sm.service_id = b.service_id AND sm.mood_id = bm.mood_id
    WHERE bm.booking_id = b.id), '[]'::json) AS moods,
  COALESCE((SELECT json_agg(json_build_object(
    'id', sp.id, 'paymentType', sp.payment_type, 'method', sp.payment_method,
    'reference', sp.payment_reference, 'amount', sp.amount, 'actualAmount', sp.actual_amount, 'paymentStatus', sp.payment_status,
    'receiptUrl', sp.receipt_url, 'receiptPublicId', sp.receipt_public_id,
    'submittedAt', sp.submitted_at, 'approvedAt', sp.approved_at,
    'accessCode', sp.access_code, 'authorizationUrl', sp.authorization_url,
    'paymentRejectionReason', sp.payment_rejection_reason,
    'reviewedBy', CASE WHEN reviewer.id IS NULL THEN NULL
      ELSE json_build_object('id', reviewer.id, 'fullName', reviewer.full_name) END,
    'reviewedAt', sp.reviewed_at, 'createdAt', sp.created_at, 'updatedAt', sp.updated_at
  ) ORDER BY sp.created_at DESC)
    FROM studio_booking_payments sp LEFT JOIN profiles reviewer ON reviewer.id = sp.reviewed_by
    WHERE sp.booking_id = b.id), '[]'::json) AS payments,
  COALESCE((SELECT SUM(COALESCE(sp.actual_amount, sp.amount)) FROM studio_booking_payments sp
    WHERE sp.booking_id = b.id AND sp.payment_status = 'paid'), 0) AS paid_total,
  COALESCE((SELECT SUM(a.amount) FROM studio_booking_payment_allocations a
    JOIN studio_booking_payments sp ON sp.id = a.payment_id
    WHERE sp.booking_id = b.id AND sp.payment_status = 'paid' AND a.component = 'shoot'), 0) AS paid_shoot,
  COALESCE((SELECT SUM(a.amount) FROM studio_booking_payment_allocations a
    JOIN studio_booking_payments sp ON sp.id = a.payment_id
    WHERE sp.booking_id = b.id AND sp.payment_status = 'paid' AND a.component = 'additional_photos'), 0) AS paid_additional_photos
  FROM studio_bookings b
  JOIN profiles p ON p.id = b.customer_id
  LEFT JOIN studio_services s ON s.id = b.service_id
  LEFT JOIN studio_availability_dates ad ON ad.id = b.availability_date_id
  LEFT JOIN studio_availability_slots sl ON sl.id = b.availability_slot_id
    AND sl.availability_date_id = b.availability_date_id
  `;

function dateString(value: unknown): string { return String(value).slice(0, 10); }
function dateTime(value: unknown): string | null { return value ? new Date(value as string | Date).toISOString() : null; }
function nullableNumber(value: unknown): number | null { return value === null || value === undefined ? null : Number(value); }
function nonNegativeNumberOr(value: unknown, fallback: number): number {
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}
function mapBooking(row: Record<string, unknown>): StudioBooking {
  const hasDate = row['detail_date_id'] !== null && row['detail_date_id'] !== undefined;
  const hasSlot = row['detail_slot_id'] !== null && row['detail_slot_id'] !== undefined;
  const hasBookingDate = row['booking_date'] !== null && row['booking_date'] !== undefined;
  const inspirationRows = (row['inspirations'] as Record<string, unknown>[] | null) ?? [];
  const moodRows = (row['moods'] as Record<string, unknown>[] | null) ?? [];
  const items = Array.isArray(row['items']) ? row['items'] as StudioBookingItem[] : [];
  const includedPhotoAllowance = nonNegativeNumberOr(
    row['package_included_photo_count'], Number(row['included_photo_allowance_snapshot'] ?? 0),
  );
  const additionalPhotoRate = nonNegativeNumberOr(
    row['additional_photo_rate_snapshot'], 0,
  );
  const serviceSnapshot = items.find((item) => item.itemType === 'studio_service');
  const payments = ((row['payments'] as Record<string, unknown>[] | null) ?? []).map((payment) => ({
    id: payment['id'] as string,
    paymentType: 'studio' as const,
    method: payment['method'] as StudioBookingPayment['method'],
    reference: payment['reference'] as string,
    amount: Number(payment['amount']),
    actualAmount: nullableNumber(payment['actualAmount']) ?? (payment['method'] === 'paystack' && payment['paymentStatus'] === 'paid'
      ? Number(payment['amount']) : null),
    paymentStatus: payment['paymentStatus'] as StudioBookingPayment['paymentStatus'],
    receiptUrl: (payment['receiptUrl'] as string | null) ?? null,
    receiptPublicId: (payment['receiptPublicId'] as string | null) ?? null,
    submittedAt: dateTime(payment['submittedAt']),
    approvedAt: dateTime(payment['approvedAt']),
    accessCode: (payment['accessCode'] as string | null) ?? null,
    authorizationUrl: (payment['authorizationUrl'] as string | null) ?? null,
    paymentRejectionReason: (payment['paymentRejectionReason'] as string | null) ?? null,
    reviewedBy: payment['reviewedBy'] as StudioBookingPayment['reviewedBy'],
    reviewedAt: dateTime(payment['reviewedAt']),
    createdAt: dateTime(payment['createdAt'])!,
    updatedAt: dateTime(payment['updatedAt'])!,
  }));
  const financialSummary = row['booking_total'] === null ? null : calculateStudioBookingFinancialSummary({
    shootCost: Number(row['shoot_cost_snapshot'] ?? row['booking_total']),
    initialDepositRequired: nullableNumber(row['initial_deposit_required']),
    includedPhotoAllowance,
    additionalPhotoCount: Number(row['additional_photo_count'] ?? 0),
    additionalPhotoRate,
    additionalPhotoCharges: nullableNumber(row['additional_photo_charges']),
    totalPaidApproved: Number(row['paid_total'] ?? 0),
    paidShoot: Number(row['paid_shoot'] ?? 0),
    paidAdditionalPhotos: Number(row['paid_additional_photos'] ?? 0),
  });
  return {
    id: row['id'] as string,
    isTest: Boolean(row['is_test']),
    bookingReference: row['booking_reference'] as string,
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
    payment: payments[0] ?? null,
    payments,
    financialSummary,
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
    moods: items.some((item) => item.itemType === 'mood') ? items
      .filter((item) => item.itemType === 'mood').map((item) => ({
        id: item.originalId, name: item.name, slug: item.slug ?? '', description: item.description,
        imageUrl: item.imageUrl, additionalPrice: item.unitPrice,
      })) : moodRows.map((mood) => ({
      id: mood['id'] as string, name: mood['name'] as string, slug: mood['slug'] as string,
      description: (mood['description'] as string | null) ?? null,
      imageUrl: (mood['imageUrl'] as string | null) ?? null,
      additionalPrice: nullableNumber(mood['additionalPrice']),
    })),
    pricingOptionId: (row['pricing_option_id'] as string | null) ?? null,
    pricingPackageId: (row['pricing_package_id'] as string | null) ?? null,
    pricingAddonIds: Array.isArray(row['pricing_addon_ids']) ? row['pricing_addon_ids'] as string[] : [],
    createdAt: new Date(row['created_at'] as string | Date).toISOString(),
    updatedAt: new Date(row['updated_at'] as string | Date).toISOString(),
  };
}
async function loadBooking(client: PoolClient | typeof pool, id: string, customerId: string, submittedOnly = false, includeTest = false): Promise<StudioBooking | null> {
  const result = await client.query(`${bookingSelect}
    WHERE b.id = $1 AND b.customer_id = $2 AND ($3::boolean OR b.is_test = false) ${submittedOnly ? "AND b.submitted_at IS NOT NULL" : "AND b.status = 'draft'"}`,
  [id, customerId, includeTest]);
  return result.rows[0] ? mapBooking(result.rows[0] as Record<string, unknown>) : null;
}
async function syncDraftInspirations(client: PoolClient, bookingId: string, ids: string[]): Promise<void> {
  await client.query('DELETE FROM studio_booking_inspirations WHERE booking_id = $1', [bookingId]);
  const uniqueIds = [...new Set(ids)];
  for (const inspirationId of uniqueIds) {
    await client.query('INSERT INTO studio_booking_inspirations (booking_id, inspiration_id) VALUES ($1, $2)', [bookingId, inspirationId]);
  }
}
async function syncBookingMoods(client: PoolClient, bookingId: string, ids: string[]): Promise<void> {
  await client.query('DELETE FROM studio_booking_moods WHERE booking_id = $1', [bookingId]);
  for (const moodId of ids) {
    await client.query('INSERT INTO studio_booking_moods (booking_id, mood_id) VALUES ($1, $2)', [bookingId, moodId]);
  }
}

async function loadActiveServiceInspirations(
  client: PoolClient,
  serviceId: string,
  inspirationIds: string[],
): Promise<Record<string, unknown>[]> {
  if (!inspirationIds.length) return [];
  const inspirations = await client.query(`SELECT id, title, description, image_url, image_public_id, kind, price
    FROM studio_inspirations WHERE id = ANY($1::uuid[]) AND is_active = true ORDER BY id FOR SHARE`, [inspirationIds]);
  const assignments = await client.query(`SELECT inspiration_id FROM studio_service_inspirations
    WHERE service_id = $1 AND inspiration_id = ANY($2::uuid[]) ORDER BY inspiration_id FOR SHARE`, [serviceId, inspirationIds]);
  if (inspirations.rows.length !== inspirationIds.length || assignments.rows.length !== inspirationIds.length) {
    throw AppError.badRequest('One or more selected inspirations are inactive or not associated with the selected service');
  }
  return inspirations.rows as Record<string, unknown>[];
}

async function loadActiveServiceMoods(
  client: PoolClient,
  serviceId: string,
  moodIds: string[],
): Promise<Record<string, unknown>[]> {
  if (!moodIds.length) return [];
  const moods = await client.query(`SELECT id, is_active FROM studio_moods
    WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE`, [moodIds]);
  const assignments = await client.query(`SELECT mood_id FROM studio_service_moods
    WHERE service_id = $1 AND mood_id = ANY($2::uuid[]) ORDER BY mood_id FOR SHARE`, [serviceId, moodIds]);
  const activeIds = (moods.rows as { id: string; is_active: boolean }[])
    .filter((mood) => mood.is_active).map((mood) => mood.id);
  const associatedIds = (assignments.rows as { mood_id: string }[]).map((row) => row.mood_id);
  assertStudioMoodSelection(moodIds, activeIds, associatedIds);
  const result = await client.query(`SELECT m.id, m.name, m.slug, m.description, m.image_url, sm.additional_price
    FROM studio_service_moods sm JOIN studio_moods m ON m.id = sm.mood_id
    WHERE sm.service_id = $1 AND sm.mood_id = ANY($2::uuid[]) AND m.is_active = true
    ORDER BY m.id FOR SHARE OF sm, m`, [serviceId, moodIds]);
  return result.rows as Record<string, unknown>[];
}

interface BookingCatalogSnapshot {
  items: StudioBookingItem[];
  total: number;
  includedPhotoAllowance: number;
  serviceDurationMinutes: number;
  makeupDurationMinutes: number;
}

async function createBookingCatalogSnapshot(
  client: PoolClient,
  serviceId: string,
  inspirationIds: string[],
  moodIds: string[],
  makeupServiceIds: string[],
  pricingOptionId?: string | null,
  pricingPackageId?: string | null,
  pricingAddonIds: string[] = [],
): Promise<BookingCatalogSnapshot> {
  const serviceResult = await client.query(`SELECT id, name, slug, description, tagline, starting_price, duration_minutes,
      estimated_photo_count, included_photo_count, cover_image_url, cover_image_public_id
    FROM studio_services WHERE id = $1 AND is_active = true FOR SHARE`, [serviceId]);
  const service = serviceResult.rows[0] as Record<string, unknown> | undefined;
  if (!service) throw AppError.conflict('The selected Studio service is no longer active');
  const optionCountResult = await client.query('SELECT COUNT(*)::int AS count FROM studio_pricing_options WHERE service_id=$1', [serviceId]);
  const hasPricingOptions = Number((optionCountResult.rows[0] as { count: number }).count) > 0;
  let option: Record<string, unknown> | undefined;
  let packageRow: Record<string, unknown> | undefined;
  let packageInclusions: Array<Record<string, unknown>> = [];
  if (pricingOptionId || pricingPackageId || hasPricingOptions) {
    if (!pricingOptionId || !pricingPackageId) throw AppError.badRequest('Select an active pricing option and package for this Studio service');
    const optionResult = await client.query(`SELECT id, service_id, name, description FROM studio_pricing_options
      WHERE id=$1 AND service_id=$2 AND is_active=true FOR SHARE`, [pricingOptionId, serviceId]);
    option = optionResult.rows[0] as Record<string, unknown> | undefined;
    if (!option) throw AppError.badRequest('The selected pricing option is inactive or does not belong to this Studio service');
    const packageResult = await client.query(`SELECT id, pricing_option_id, name, description, outfit_count, price, included_soft_copy_count
      FROM studio_pricing_packages WHERE id=$1 AND pricing_option_id=$2 AND is_active=true FOR SHARE`, [pricingPackageId, pricingOptionId]);
    packageRow = packageResult.rows[0] as Record<string, unknown> | undefined;
    if (!packageRow) throw AppError.badRequest('The selected package is inactive or does not belong to this pricing option');
    const inclusionsResult = await client.query(`SELECT name, description, sort_order FROM studio_pricing_package_inclusions WHERE package_id=$1 ORDER BY sort_order,id`, [pricingPackageId]);
    packageInclusions = inclusionsResult.rows as Record<string, unknown>[];
  } else if (service['starting_price'] === null) {
    throw AppError.conflict('The selected Studio service does not have a configured base price');
  }

  const inspirationRows = await loadActiveServiceInspirations(client, serviceId, inspirationIds);
  const moodRows = await loadActiveServiceMoods(client, serviceId, moodIds);
  const makeupResult = makeupServiceIds.length ? await client.query(`SELECT id, name, description, slug, starting_price, duration_minutes, images
    FROM shared_services WHERE id = ANY($1::uuid[]) AND service_type = 'makeup' AND is_active = true ORDER BY id FOR SHARE`, [makeupServiceIds]) : { rows: [] };
  if (makeupResult.rows.length !== makeupServiceIds.length) {
    throw AppError.badRequest('One or more selected Makeup services are inactive or do not exist');
  }

  const inspirationById = new Map(inspirationRows.map((row) => [row['id'] as string, row]));
  const moodById = new Map(moodRows.map((row) => [row['id'] as string, row]));
  const makeupById = new Map((makeupResult.rows as Record<string, unknown>[]).map((row) => [row['id'] as string, row]));
  const servicePrice = packageRow ? 0 : Number(service['starting_price']);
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

  if (packageRow && option) {
    const packagePrice = Number(packageRow['price']);
    const outfitCount = packageRow['outfit_count'] === null ? null : Number(packageRow['outfit_count']);
    const softCopies = Number(packageRow['included_soft_copy_count']);
    items.push({ itemType: 'pricing_package', originalId: packageRow['id'] as string,
      slug: null, name: packageRow['name'] as string, description: (packageRow['description'] as string | null) ?? null,
      tagline: null, imageUrl: null, imagePublicId: null, images: [], kind: null,
      quantity: outfitCount ?? 1, unitPrice: packagePrice, subtotal: packagePrice,
      durationMinutes: null, estimatedPhotoCount: null, pricingOptionId: option['id'] as string,
      pricingOptionName: option['name'] as string, pricingPackageId: packageRow['id'] as string,
      outfitCount, includedSoftCopyCount: softCopies,
      inclusions: packageInclusions.map((entry) => ({ name: entry['name'] as string,
        description: (entry['description'] as string | null) ?? null, sortOrder: Number(entry['sort_order']) })) });
  }

  const uniqueAddonIds = [...new Set(pricingAddonIds)];
  const addonResult = uniqueAddonIds.length ? await client.query(`SELECT id,name,description,price FROM studio_pricing_addons
    WHERE id=ANY($1::uuid[]) AND service_id=$2 AND is_active=true
      AND (pricing_option_id IS NULL OR pricing_option_id=$3)
      AND (package_id IS NULL OR package_id=$4) ORDER BY id FOR SHARE`,
    [uniqueAddonIds, serviceId, pricingOptionId ?? null, pricingPackageId ?? null]) : { rows: [] };
  if (addonResult.rows.length !== uniqueAddonIds.length) throw AppError.badRequest('One or more selected pricing add-ons are inactive or not applicable to the selected package');
  for (const row of addonResult.rows as Record<string, unknown>[]) {
    const unitPrice = Number(row['price']);
    items.push({ itemType:'pricing_addon', originalId:row['id'] as string, slug:null, name:row['name'] as string,
      description:(row['description'] as string|null)??null,tagline:null,imageUrl:null,imagePublicId:null,images:[],kind:null,
      quantity:1,unitPrice,subtotal:unitPrice,durationMinutes:null,estimatedPhotoCount:null });
  }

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

  for (const id of moodIds) {
    const row = moodById.get(id)!;
    const unitPrice = row['additional_price'] === null ? 0 : Number(row['additional_price']);
    items.push({
      itemType: 'mood', originalId: id, slug: row['slug'] as string, name: row['name'] as string,
      description: (row['description'] as string | null) ?? null, tagline: null,
      imageUrl: (row['image_url'] as string | null) ?? null, imagePublicId: null, images: [], kind: null,
      quantity: 1, unitPrice, subtotal: unitPrice, durationMinutes: null, estimatedPhotoCount: null,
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
    includedPhotoAllowance: packageRow ? Number(packageRow['included_soft_copy_count']) : Number(service['included_photo_count'] ?? 0),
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

export async function createStudioBookingDraft(customerId: string): Promise<StudioBooking> {
  const result = await pool.query("INSERT INTO studio_bookings (customer_id, status) VALUES ($1, 'draft') RETURNING id", [customerId]);
  const booking = await loadBooking(pool, (result.rows[0] as { id: string }).id, customerId, false, true);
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
    const catalog = await createBookingCatalogSnapshot(client, input.serviceId, input.inspirationIds, input.moodIds, input.makeupServiceIds,
      input.pricingOptionId, input.pricingPackageId, input.pricingAddonIds ?? []);
    const studioSettings = await getStudioScheduleSettings();

    await lockAvailabilityDate(client, input.bookingDate);
    const dateResult = await client.query('SELECT is_open FROM studio_availability_dates WHERE availability_date = $1::date FOR SHARE', [input.bookingDate]);
    if (dateResult.rows[0] && !(dateResult.rows[0] as { is_open: boolean }).is_open) throw AppError.conflict('The selected date is blocked by the studio');
    if (await findAvailabilityBlock(client, input.bookingDate)) throw AppError.conflict('The selected date is blocked by the studio');

    const startMinute = timeToMinutes(input.bookedStartTime);
    const hour = Math.floor(startMinute / 60);
    const endMinute = startMinute + catalog.serviceDurationMinutes;
    if (!isStudioBookingWithinHours(studioSettings.operatingHours, input.bookingDate, input.bookedStartTime, catalog.serviceDurationMinutes)) {
      throw AppError.conflict('The selected time is outside the studio working hours');
    }
    const endTime = timeFromMinutes(endMinute);
    const studioNow = getStudioDateAndTime();
    if (input.bookingDate < studioNow.date || (input.bookingDate === studioNow.date && input.bookedStartTime <= studioNow.time)) {
      throw AppError.conflict('The selected date and time have passed');
    }
    for (let occupiedHour = hour; occupiedHour < Math.ceil(endMinute / 60); occupiedHour++) {
      const occupiedStart = `${String(occupiedHour).padStart(2, '0')}:00`;
      const occupiedEnd = `${String(occupiedHour + 1).padStart(2, '0')}:00`;
      const bookedCount = await countBookingsOverlappingHour(client, input.bookingDate, occupiedStart, occupiedEnd, bookingId);
      if (bookedCount >= studioSettings.hourlyCapacity) throw AppError.conflict(`The ${occupiedStart} booking hour has reached its capacity`);
    }

    const makeup = makeupSchedule(input.bookingDate, input.bookedStartTime, catalog.makeupDurationMinutes);
  await client.query(`INSERT INTO studio_bookings (
        id, customer_id, status, is_test, service_id, booking_date, booked_start_time, booked_end_time,
        preferred_location, number_of_people, special_requests, additional_notes, email, phone_number, submitted_at,
        items, booking_total, makeup_start_date, makeup_start_time, makeup_end_date, makeup_end_time,
        pricing_option_id, pricing_package_id, pricing_addon_ids,
        shoot_cost_snapshot, initial_deposit_required, included_photo_allowance_snapshot,
        additional_photo_rate_snapshot
      ) VALUES ($1, $2, 'pending_review', $3, $4, $5::date, $6::time, $7::time, $8, $9, $10, $11, $12, $13,
        now(), $14::jsonb, $15, $16::date, $17::time, $18::date, $19::time, $20, $21, $22::jsonb, $15, $23, $24, $25)`, [
      bookingId, customerId, input.isTest ?? false, input.serviceId, input.bookingDate, input.bookedStartTime, endTime,
      input.preferredLocation, input.numberOfPeople, input.specialRequests ?? null, input.additionalNotes ?? null,
      input.email ?? null, input.phoneNumber ?? null, JSON.stringify(catalog.items), catalog.total,
      makeup?.startDate ?? null, makeup?.startTime ?? null, makeup?.endDate ?? null, makeup?.endTime ?? null,
      input.pricingOptionId ?? null, input.pricingPackageId ?? null, JSON.stringify(input.pricingAddonIds ?? []),
      calculateStudioDeposit(catalog.total, await getPhotographyDepositPercentage(client)), catalog.includedPhotoAllowance, await getAdditionalPhotoRate(client),
    ]);
    await syncDraftInspirations(client, bookingId, input.inspirationIds);
    await syncBookingMoods(client, bookingId, input.moodIds);
    await createPendingReferralReward(client,'studio',bookingId);
    const booking = await loadBooking(client, bookingId, customerId, true, true);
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
        preferred_location, number_of_people, special_requests, additional_notes, email, phone_number, items,
        pricing_option_id, pricing_package_id, pricing_addon_ids
      FROM studio_bookings WHERE id = $1 AND customer_id = $2 AND is_test = false AND submitted_at IS NOT NULL FOR UPDATE`, [id, customerId]);
    const current = currentResult.rows[0] as Record<string, unknown> | undefined;
    if (!current) { await client.query('ROLLBACK'); return null; }

    const paymentResult = await client.query(`SELECT payment_status, receipt_url, receipt_public_id
      FROM studio_booking_payments WHERE booking_id = $1 FOR UPDATE`, [id]);
    const payments = paymentResult.rows as { payment_status: string; receipt_url: string | null; receipt_public_id: string | null }[];
    if (payments.some((payment) => payment.receipt_url !== null || payment.receipt_public_id !== null)) {
      throw AppError.conflict('A Studio booking cannot be edited after payment proof has been uploaded');
    }
    if (payments.some((payment) => ['paid', 'pending', 'pending_approval', 'initializing'].includes(payment.payment_status))) {
      throw AppError.conflict('A Studio booking cannot be edited while a payment is pending or has been approved');
    }
    const gallery = await client.query('SELECT 1 FROM studio_booking_galleries WHERE booking_id = $1', [id]);
    if (gallery.rows.length) throw AppError.conflict('A Studio booking cannot be edited after its photo gallery is created');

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
    const moodIds = input.moodIds ?? currentItems.filter((item) => item.itemType === 'mood').map((item) => item.originalId)
      .concat(currentItems.some((item) => item.itemType === 'mood') ? [] :
        ((await client.query('SELECT mood_id FROM studio_booking_moods WHERE booking_id = $1 ORDER BY mood_id', [id])).rows as { mood_id: string }[])
          .map((row) => row.mood_id));
    const makeupServiceIds = input.makeupServiceIds ?? currentItems
      .filter((item) => item.itemType === 'makeup').map((item) => item.originalId);
    const serviceChanged = serviceId !== (current['service_id'] as string | null);
    const pricingOptionId = input.pricingOptionId === undefined ? (serviceChanged ? null : current['pricing_option_id'] as string | null) : input.pricingOptionId;
    const pricingPackageId = input.pricingPackageId === undefined ? (serviceChanged ? null : current['pricing_package_id'] as string | null) : input.pricingPackageId;
    const currentAddonIds = Array.isArray(current['pricing_addon_ids']) ? current['pricing_addon_ids'] as string[] : [];
    const pricingAddonIds = input.pricingAddonIds ?? (serviceChanged ? [] : currentAddonIds);
    const catalog = await createBookingCatalogSnapshot(client, serviceId, inspirationIds, moodIds, makeupServiceIds,
      pricingOptionId, pricingPackageId, pricingAddonIds);
    const studioSettings = await getStudioScheduleSettings();

    await lockAvailabilityDate(client, bookingDate);
    const dateResult = await client.query('SELECT is_open FROM studio_availability_dates WHERE availability_date = $1::date FOR SHARE', [bookingDate]);
    if (dateResult.rows[0] && !(dateResult.rows[0] as { is_open: boolean }).is_open) throw AppError.conflict('The selected date is blocked by the studio');
    if (await findAvailabilityBlock(client, bookingDate)) throw AppError.conflict('The selected date is blocked by the studio');

    const startMinute = timeToMinutes(bookedStartTime);
    const hour = Math.floor(startMinute / 60);
    const endMinute = startMinute + catalog.serviceDurationMinutes;
    if (!isStudioBookingWithinHours(studioSettings.operatingHours, bookingDate, bookedStartTime, catalog.serviceDurationMinutes)) {
      throw AppError.conflict('The selected time is outside the studio working hours');
    }
    const endTime = timeFromMinutes(endMinute);
    const studioNow = getStudioDateAndTime();
    if (bookingDate < studioNow.date || (bookingDate === studioNow.date && bookedStartTime <= studioNow.time)) {
      throw AppError.conflict('The selected date and time have passed');
    }
    for (let occupiedHour = hour; occupiedHour < Math.ceil(endMinute / 60); occupiedHour++) {
      const occupiedStart = `${String(occupiedHour).padStart(2, '0')}:00`;
      const occupiedEnd = `${String(occupiedHour + 1).padStart(2, '0')}:00`;
      const bookedCount = await countBookingsOverlappingHour(client, bookingDate, occupiedStart, occupiedEnd, id);
      if (bookedCount >= studioSettings.hourlyCapacity) throw AppError.conflict(`The ${occupiedStart} booking hour has reached its capacity`);
    }

    const makeup = makeupSchedule(bookingDate, bookedStartTime, catalog.makeupDurationMinutes);
    await syncDraftInspirations(client, id, inspirationIds);
    await syncBookingMoods(client, id, moodIds);
    await client.query(`UPDATE studio_bookings SET service_id = $2, booking_date = $3::date,
      booked_start_time = $4::time, booked_end_time = $5::time, availability_date_id = NULL,
      availability_slot_id = NULL, preferred_location = $6, number_of_people = $7,
      special_requests = $8, additional_notes = $9, email = $10, phone_number = $11,
      items = $12::jsonb, booking_total = $13, shoot_cost_snapshot = $13,
      pricing_option_id=$21, pricing_package_id=$22, pricing_addon_ids=$23::jsonb,
      initial_deposit_required = $18, included_photo_allowance_snapshot = $19,
      additional_photo_rate_snapshot = $20, additional_photo_count = 0,
      additional_photo_charges = 0, makeup_start_date = $14::date,
      makeup_start_time = $15::time, makeup_end_date = $16::date, makeup_end_time = $17::time
      WHERE id = $1`, [id, serviceId, bookingDate, bookedStartTime, endTime, preferredLocation,
      numberOfPeople, specialRequests, additionalNotes, email, phoneNumber, JSON.stringify(catalog.items), catalog.total,
      makeup?.startDate ?? null, makeup?.startTime ?? null, makeup?.endDate ?? null, makeup?.endTime ?? null,
      calculateStudioDeposit(catalog.total, await getPhotographyDepositPercentage(client)), catalog.includedPhotoAllowance, await getAdditionalPhotoRate(client),
      pricingOptionId, pricingPackageId, JSON.stringify(pricingAddonIds)]);
    const updated = await loadBooking(client, id, customerId, true);
    await client.query('COMMIT');
    return updated;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function listStudioBookingDrafts(customerId: string): Promise<StudioBooking[]> {
  const result = await pool.query("SELECT id FROM studio_bookings WHERE is_test = false AND customer_id = $1 AND status = 'draft' ORDER BY updated_at DESC", [customerId]);
  const bookings = await Promise.all((result.rows as { id: string }[]).map((row) => loadBooking(pool, row.id, customerId)));
  return bookings.filter((booking): booking is StudioBooking => booking !== null);
}
export async function findStudioBookingDraft(id: string, customerId: string): Promise<StudioBooking | null> {
  return loadBooking(pool, id, customerId);
}
export async function findSubmittedStudioBooking(id: string, customerId: string, includeTest = false): Promise<StudioBooking | null> {
  return loadBooking(pool, id, customerId, true, includeTest);
}
export async function listCustomerSubmittedStudioBookings(customerId: string): Promise<StudioBooking[]> {
  const result = await pool.query(`SELECT id FROM studio_bookings
    WHERE is_test = false AND customer_id = $1 AND submitted_at IS NOT NULL
    ORDER BY booking_date DESC, booked_start_time ASC, submitted_at DESC`, [customerId]);
  const ids = (result.rows as { id: string }[]).map((row) => row.id);
  if (!ids.length) return [];
  const bookings = await pool.query(`${bookingSelect} WHERE b.id = ANY($1::uuid[]) AND b.customer_id = $2 AND b.submitted_at IS NOT NULL
    ORDER BY array_position($1::uuid[], b.id)`, [ids, customerId]);
  return (bookings.rows as Record<string, unknown>[]).map(mapBooking);
}
export async function findSubmittedStudioBookingAdmin(id: string, clientOrPool: PoolClient | typeof pool | undefined = pool, includeTest = false): Promise<StudioBooking | null> {
  const result = await (clientOrPool ?? pool).query(`${bookingSelect} WHERE b.id = $1 AND b.submitted_at IS NOT NULL ${includeTest ? '' : 'AND b.is_test = false'}`, [id]);
  return result.rows[0] ? mapBooking(result.rows[0] as Record<string, unknown>) : null;
}
export async function listSubmittedStudioBookingsAdmin(filters: AdminStudioBookingFilters): Promise<StudioBooking[]> {
  const clauses = ['b.submitted_at IS NOT NULL'];
  if (!filters.includeTest) clauses.push('b.is_test = false');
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
  const client = await pool.connect();
  try { await client.query('BEGIN');
    const result = await client.query(`UPDATE studio_bookings SET status = $2 WHERE id = $1 AND submitted_at IS NOT NULL RETURNING id`, [id,status]);
    if (!result.rows[0]) { await client.query('ROLLBACK'); return null; }
    if (status==='completed') await grantEligibleReferralReward(client,'studio',id);
    const booking=await findSubmittedStudioBookingAdmin(id,client); await client.query('COMMIT'); return booking;
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}

export async function submitStudioBookingPaymentProof(
  id: string,
  customerId: string,
  input: SubmitStudioBookingPaymentProofInput,
): Promise<StudioBooking | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const payment = await createStudioPaymentAttemptInTransaction(client, id, customerId, 'bank_transfer', input.amount, {
      paymentStatus: 'pending_approval', receiptUrl: input.receiptUrl, receiptPublicId: input.receiptPublicId,
    });
    if (!payment) { await client.query('ROLLBACK'); return null; }
    const result = await loadBooking(client, id, customerId, true);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export interface StudioPaymentAttemptCreation {
  id: string;
  reference: string;
  amount: number;
  customerEmail: string;
}

async function createStudioPaymentAttemptInTransaction(
  client: PoolClient,
  bookingId: string,
  customerId: string,
  method: 'bank_transfer' | 'paystack',
  requestedAmount: number | undefined,
  options: { paymentStatus: 'initializing' | 'pending_approval'; receiptUrl?: string; receiptPublicId?: string },
): Promise<StudioPaymentAttemptCreation | null> {
  const bookingResult = await client.query(`SELECT b.id, b.shoot_cost_snapshot, b.initial_deposit_required,
      b.included_photo_allowance_snapshot, b.additional_photo_count, b.additional_photo_rate_snapshot,
      b.additional_photo_charges, p.email AS customer_email
    FROM studio_bookings b JOIN profiles p ON p.id = b.customer_id
    WHERE b.id = $1 AND b.customer_id = $2 AND b.submitted_at IS NOT NULL FOR UPDATE OF b`, [bookingId, customerId]);
  const booking = bookingResult.rows[0] as Record<string, unknown> | undefined;
  if (!booking) return null;

  const totalsResult = await client.query(`SELECT
      (SELECT COALESCE(SUM(COALESCE(actual_amount, amount)), 0) FROM studio_booking_payments
        WHERE booking_id = $1 AND payment_status = 'paid') AS paid_total,
      (SELECT COALESCE(SUM(a.amount), 0) FROM studio_booking_payment_allocations a
        JOIN studio_booking_payments p ON p.id = a.payment_id
        WHERE p.booking_id = $1 AND p.payment_status = 'paid' AND a.component = 'shoot') AS paid_shoot,
      (SELECT COALESCE(SUM(a.amount), 0) FROM studio_booking_payment_allocations a
        JOIN studio_booking_payments p ON p.id = a.payment_id
        WHERE p.booking_id = $1 AND p.payment_status = 'paid' AND a.component = 'additional_photos') AS paid_photos,
      (SELECT COUNT(*) FROM studio_booking_payments
        WHERE booking_id = $1 AND payment_status IN ('paid', 'initializing', 'pending', 'pending_approval')) AS has_payment,
      (SELECT COUNT(*) FROM studio_booking_payments WHERE booking_id = $1
        AND payment_status IN ('initializing', 'pending', 'pending_approval')) AS has_active_payment`, [bookingId]);
  const totals = totalsResult.rows[0] as Record<string, unknown>;
  const shootCost = Number(booking['shoot_cost_snapshot']);
  const photoCharges = Number(booking['additional_photo_charges']);
  const paid = Number(totals['paid_total']);
  const currentFinancialSummary = calculateStudioBookingFinancialSummary({
    shootCost,
    initialDepositRequired: Number(booking['initial_deposit_required']),
    includedPhotoAllowance: Number(booking['included_photo_allowance_snapshot'] ?? 0),
    additionalPhotoCount: Number(booking['additional_photo_count'] ?? 0),
    additionalPhotoRate: Number(booking['additional_photo_rate_snapshot'] ?? 0),
    additionalPhotoCharges: photoCharges,
    totalPaidApproved: paid,
    paidShoot: Number(totals['paid_shoot']),
    paidAdditionalPhotos: Number(totals['paid_photos']),
  });
  const outstanding = currentFinancialSummary.totalOutstanding;
  if (outstanding <= 0) throw AppError.conflict('Studio booking is fully paid');
  if (Number(totals['has_active_payment']) > 0) throw AppError.conflict('An active payment is already awaiting completion or review');
  // Only verified, paid transactions reduce the amount a customer may pay.
  // Pending Paystack attempts and transfer receipts remain in history but do
  // not change booking eligibility or reserve the outstanding balance.
  const available = outstanding;
  const firstPayment = Number(totals['has_payment']) === 0;
  const deposit = Number(booking['initial_deposit_required']);
  const amount = requestedAmount ?? (firstPayment ? deposit : available);
  if (!Number.isFinite(amount) || amount <= 0) throw AppError.badRequest('Payment amount must be greater than zero');
  if (firstPayment && !isValidInitialStudioPaymentAmount(method, amount, deposit)) {
    throw AppError.badRequest(method === 'paystack'
      ? 'The initial Paystack payment must be at least the configured initial deposit'
      : 'The initial payment must equal the configured initial deposit');
  }
  if (!isWithinOutstandingStudioBalance(amount, available)) {
    throw AppError.badRequest('Payment amount exceeds the outstanding booking balance');
  }

  const allocations = allocateStudioPayment(amount,
    Math.max(0, shootCost - Number(totals['paid_shoot'])),
    Math.max(0, photoCharges - Number(totals['paid_photos'])));
  const paymentId = randomUUID();
  const reference = `ALEVA-STUDIO-${paymentId.replaceAll('-', '').toUpperCase()}`;
  await client.query(`INSERT INTO studio_booking_payments (
      id, booking_id, payment_method, payment_reference, amount, payment_status,
      receipt_url, receipt_public_id, submitted_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $6::varchar(20) = 'pending_approval'::varchar(20) THEN now() ELSE NULL END)`, [
    paymentId, bookingId, method, reference, amount, options.paymentStatus,
    options.receiptUrl ?? null, options.receiptPublicId ?? null,
  ]);
  for (const allocation of allocations) {
    await client.query(`INSERT INTO studio_booking_payment_allocations (payment_id, component, amount)
      VALUES ($1, $2, $3)`, [paymentId, allocation.component, allocation.amount]);
  }
  return { id: paymentId, reference, amount, customerEmail: booking['customer_email'] as string };
}

export async function createStudioPaystackPaymentAttempt(
  bookingId: string,
  customerId: string,
  amount?: number,
): Promise<StudioPaymentAttemptCreation | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Reuse an initialization whose network request may have timed out. The
    // same reference is idempotent at Paystack and prevents a second charge.
    const existing = await client.query(`SELECT p.id, p.payment_reference, p.amount, pr.email
      FROM studio_booking_payments p
      JOIN studio_bookings b ON b.id = p.booking_id
      JOIN profiles pr ON pr.id = b.customer_id
      WHERE p.booking_id = $1 AND b.customer_id = $2 AND b.submitted_at IS NOT NULL
        AND p.payment_method = 'paystack' AND p.payment_status = 'initializing'
      FOR UPDATE OF p`, [bookingId, customerId]);
    const inFlight = existing.rows[0] as { id: string; payment_reference: string; amount: number; email: string } | undefined;
    if (inFlight) {
      if (amount !== undefined && Math.round(amount * 100) !== Math.round(Number(inFlight.amount) * 100)) {
        throw AppError.conflict('A Paystack payment for a different amount is already initializing');
      }
      await client.query('COMMIT');
      return { id: inFlight.id, reference: inFlight.payment_reference, amount: Number(inFlight.amount), customerEmail: inFlight.email };
    }
    const payment = await createStudioPaymentAttemptInTransaction(client, bookingId, customerId, 'paystack', amount, {
      paymentStatus: 'initializing',
    });
    if (!payment) { await client.query('ROLLBACK'); return null; }
    await client.query('COMMIT');
    return payment;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function saveStudioPaystackInitialization(
  paymentId: string,
  details: { authorizationUrl: string; accessCode: string },
): Promise<void> {
  await pool.query(`UPDATE studio_booking_payments SET payment_status = 'pending',
    authorization_url = $2, access_code = $3, submitted_at = COALESCE(submitted_at, now())
    WHERE id = $1 AND payment_method = 'paystack' AND payment_status = 'initializing'`,
  [paymentId, details.authorizationUrl, details.accessCode]);}

export async function decideStudioBookingPayment(
  id: string,
  adminProfileId: string,
  input: StudioBookingPaymentDecisionInput,
  paymentId?: string,
): Promise<StudioBooking | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const booking = await client.query(`SELECT id FROM studio_bookings
      WHERE id = $1 AND submitted_at IS NOT NULL FOR UPDATE`, [id]);
    if (!booking.rows[0]) { await client.query('ROLLBACK'); return null; }
    const paymentResult = await client.query(`SELECT id, payment_status, payment_method FROM studio_booking_payments
      WHERE booking_id = $1 AND ($2::uuid IS NULL OR id = $2)
      AND payment_status = 'pending_approval' ORDER BY created_at DESC FOR UPDATE`, [id, paymentId ?? null]);
    if (!paymentResult.rows.length) throw AppError.conflict('Pending bank transfer payment is not available');
    if (!paymentId && paymentResult.rows.length > 1) {
      throw AppError.conflict('Specify paymentId when more than one bank transfer is pending review');
    }
    const payment = paymentResult.rows[0] as { id: string; payment_status: StudioBookingPayment['paymentStatus']; payment_method: string };
    if (payment.payment_method !== 'bank_transfer') throw AppError.badRequest('Only bank transfer payments can be reviewed manually');
    if (payment.payment_status !== 'pending_approval') {
      throw AppError.conflict(`Payment cannot be reviewed while payment status is ${payment.payment_status}`);
    }
    const reason = input.paymentStatus === 'rejected' ? input.paymentRejectionReason : null;
    await client.query(`UPDATE studio_booking_payments SET payment_status = $2::varchar(20),
      payment_rejection_reason = $3, reviewed_by = $4, reviewed_at = now(),
      actual_amount = CASE WHEN $2::varchar(20) = 'paid'::varchar(20) THEN $5::numeric ELSE NULL END,
      approved_at = CASE WHEN $2::varchar(20) = 'paid'::varchar(20) THEN now() ELSE NULL END
      WHERE id = $1`, [payment.id, input.paymentStatus, reason, adminProfileId,
      input.paymentStatus === 'paid' ? input.actualAmount : null]);
    if (input.paymentStatus === 'paid') {
      const bookingFinance = await client.query('SELECT shoot_cost_snapshot, additional_photo_charges FROM studio_bookings WHERE id = $1', [id]);
      const finance = bookingFinance.rows[0] as { shoot_cost_snapshot: number; additional_photo_charges: number };
      const paidResult = await client.query(`SELECT
        COALESCE(SUM(CASE WHEN p.payment_method='bank_transfer' THEN COALESCE(p.actual_amount,p.amount) ELSE p.amount END),0) AS total,
        COALESCE(SUM(a.amount) FILTER (WHERE a.component='shoot'),0) AS shoot,
        COALESCE(SUM(a.amount) FILTER (WHERE a.component='additional_photos'),0) AS photos
        FROM studio_booking_payments p LEFT JOIN studio_booking_payment_allocations a ON a.payment_id=p.id
        WHERE p.booking_id=$1 AND p.payment_status='paid' AND p.id<>$2`, [id, payment.id]);
      const paid = paidResult.rows[0] as { total: number; shoot: number; photos: number };
      const amountToAllocate = Math.min(input.actualAmount, Math.max(0,
        Number(finance.shoot_cost_snapshot) + Number(finance.additional_photo_charges) - Number(paid.total)));
      await client.query('DELETE FROM studio_booking_payment_allocations WHERE payment_id = $1', [payment.id]);
      const allocations = allocateStudioPayment(amountToAllocate,
        Math.max(0, Number(finance.shoot_cost_snapshot) - Number(paid.shoot)),
        Math.max(0, Number(finance.additional_photo_charges) - Number(paid.photos)));
      for (const allocation of allocations) await client.query(`INSERT INTO studio_booking_payment_allocations (payment_id, component, amount)
        VALUES ($1, $2, $3)`, [payment.id, allocation.component, allocation.amount]);
      await grantEligibleReferralReward(client,'studio',id);
      await enqueueStudioCalendarSync(client, id, 'create');
    }
    const result = await findSubmittedStudioBookingAdmin(id, client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function findStudioPaystackPaymentByReference(reference: string): Promise<{
  id: string; bookingId: string; amount: number; status: StudioBookingPayment['paymentStatus']; isTest: boolean;
}> {
  const result = await pool.query(`SELECT p.id, p.booking_id, b.is_test, p.amount, p.payment_status
    FROM studio_booking_payments p JOIN studio_bookings b ON b.id=p.booking_id
    WHERE p.payment_reference = $1 AND p.payment_method = 'paystack'`, [reference]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw AppError.notFound('Studio payment reference not found');
  return {
    id: row['id'] as string,
    bookingId: row['booking_id'] as string,
    amount: Number(row['amount']),
    status: row['payment_status'] as StudioBookingPayment['paymentStatus'],
    isTest: Boolean(row['is_test']),
  };
}

export async function completeStudioPaystackPayment(
  reference: string,
  outcome: 'paid' | 'failed',
  verifiedAmount?: number,
  verifiedFeeAmount?: number,
): Promise<{ id: string; bookingId: string; status: StudioBookingPayment['paymentStatus'] }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lookup = await client.query(`SELECT id, booking_id FROM studio_booking_payments
      WHERE payment_reference = $1 AND payment_method = 'paystack'`, [reference]);
    const found = lookup.rows[0] as { id: string; booking_id: string } | undefined;
    if (!found) throw AppError.notFound('Studio payment reference not found');
    await client.query('SELECT id FROM studio_bookings WHERE id = $1 FOR UPDATE', [found.booking_id]);
    const paymentResult = await client.query(`SELECT id, booking_id, payment_status FROM studio_booking_payments
      WHERE id = $1 AND payment_method = 'paystack' FOR UPDATE`, [found.id]);
    const payment = paymentResult.rows[0] as { id: string; booking_id: string; payment_status: StudioBookingPayment['paymentStatus'] };
    if (payment.payment_status === 'paid') {
      await client.query('COMMIT');
      return { id: payment.id, bookingId: payment.booking_id, status: 'paid' };
    }
    if (outcome === 'paid') {
      if (!Number.isFinite(verifiedAmount) || (verifiedAmount ?? 0) <= 0) {
        throw AppError.badRequest('Verified Paystack amount is required to complete payment');
      }
      await client.query(`UPDATE studio_booking_payments SET payment_status = 'paid', actual_amount = $2, paystack_fee_amount = $3,
        approved_at = COALESCE(approved_at, now()), submitted_at = COALESCE(submitted_at, now())
        WHERE id = $1 AND payment_status IN ('initializing', 'pending', 'failed')`, [payment.id, verifiedAmount, verifiedFeeAmount ?? null]);
    } else {
      await client.query(`UPDATE studio_booking_payments SET payment_status = 'failed'
        WHERE id = $1 AND payment_status IN ('initializing', 'pending')`, [payment.id]);
    }
    const updated = await client.query('SELECT payment_status FROM studio_booking_payments WHERE id = $1', [payment.id]);
    const status = (updated.rows[0] as { payment_status: StudioBookingPayment['paymentStatus'] }).payment_status;
    if (status==='paid') {
      await grantEligibleReferralReward(client,'studio',payment.booking_id);
      await enqueueStudioCalendarSync(client, payment.booking_id, 'create');
    }
    await client.query('COMMIT');
    return { id: payment.id, bookingId: payment.booking_id, status };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
export async function updateStudioBookingDraft(id: string, customerId: string, input: UpdateStudioBookingDraftInput): Promise<StudioBooking | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const currentResult = await client.query("SELECT service_id, availability_date_id FROM studio_bookings WHERE id = $1 AND customer_id = $2 AND is_test = false AND status = 'draft' FOR UPDATE", [id, customerId]);
    if (!currentResult.rows[0]) { await client.query('ROLLBACK'); return null; }
    const currentServiceId = (currentResult.rows[0] as { service_id: string | null }).service_id;
    const previousDateId = (currentResult.rows[0] as { availability_date_id: string | null }).availability_date_id;
    const columns: Record<string, string> = {
      isTest: 'is_test',
      serviceId: 'service_id', bookingDate: 'booking_date', bookedStartTime: 'booked_start_time',
      availabilityDateId: 'availability_date_id', availabilitySlotId: 'availability_slot_id',
      preferredLocation: 'preferred_location', numberOfPeople: 'number_of_people', specialRequests: 'special_requests', additionalNotes: 'additional_notes',
      email: 'email', phoneNumber: 'phone_number', pricingOptionId: 'pricing_option_id', pricingPackageId: 'pricing_package_id',
    };
    const values: unknown[] = []; const updates: string[] = [];
    for (const [key, column] of Object.entries(columns)) {
      const value = input[key as keyof UpdateStudioBookingDraftInput];
      if (value !== undefined) {
        values.push(value);
        updates.push(`${column} = $${values.length}${key === 'bookingDate' ? '::date' : key === 'bookedStartTime' ? '::time' : ''}`);
      }
    }
    if (input.pricingAddonIds !== undefined) { values.push(JSON.stringify(input.pricingAddonIds)); updates.push(`pricing_addon_ids = $${values.length}::jsonb`); }
    if (input.serviceId !== undefined && input.serviceId !== currentServiceId) {
      if (input.pricingOptionId === undefined) { values.push(null); updates.push(`pricing_option_id=$${values.length}`); }
      if (input.pricingPackageId === undefined) { values.push(null); updates.push(`pricing_package_id=$${values.length}`); }
      if (input.pricingAddonIds === undefined) { values.push('[]'); updates.push(`pricing_addon_ids=$${values.length}::jsonb`); }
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
    const selectedInspirationIds = input.inspirationIds ??
      ((await client.query('SELECT inspiration_id FROM studio_booking_inspirations WHERE booking_id = $1 ORDER BY inspiration_id', [id])).rows as { inspiration_id: string }[])
        .map((row) => row.inspiration_id);
    const selectedMoodIds = input.moodIds ??
      ((await client.query('SELECT mood_id FROM studio_booking_moods WHERE booking_id = $1 ORDER BY mood_id', [id])).rows as { mood_id: string }[])
        .map((row) => row.mood_id);
    const serviceId = input.serviceId === undefined ? currentServiceId : input.serviceId;
    if (serviceId && selectedInspirationIds.length) {
      await loadActiveServiceInspirations(client, serviceId, selectedInspirationIds);
    }
    if (serviceId && selectedMoodIds.length) await loadActiveServiceMoods(client, serviceId, selectedMoodIds);
    if (input.inspirationIds !== undefined) await syncDraftInspirations(client, id, input.inspirationIds);
    if (input.moodIds !== undefined) await syncBookingMoods(client, id, input.moodIds);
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
    const draftResult = await client.query('SELECT * FROM studio_bookings WHERE id = $1 AND customer_id = $2 AND is_test = false FOR UPDATE', [id, customerId]);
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
    const studioSettings = await getStudioScheduleSettings();
    if (!(draft['preferred_location'] as string | null)?.trim()) throw AppError.badRequest('Preferred location is required');
    if (!draft['number_of_people']) throw AppError.badRequest('Number of people is required');

    const serviceResult = await client.query(`SELECT id, duration_minutes FROM studio_services WHERE id = $1 AND is_active = true FOR SHARE`, [serviceId]);
    if (!serviceResult.rows.length) throw AppError.conflict('The selected Studio service is no longer active');

    await lockAvailabilityDate(client, bookingDate);
    const dateResult = await client.query('SELECT is_open FROM studio_availability_dates WHERE availability_date = $1::date FOR SHARE', [bookingDate]);
    if (dateResult.rows[0] && !(dateResult.rows[0] as { is_open: boolean }).is_open) throw AppError.conflict('The selected date is blocked by the studio');
    if (await findAvailabilityBlock(client, bookingDate)) throw AppError.conflict('The selected date is blocked by the studio');

    const startMinute = timeToMinutes(startTime);
    const hour = Math.floor(startMinute / 60);
    const durationMinutes = (serviceResult.rows[0] as { duration_minutes: number | null }).duration_minutes ?? 60;
    if (!isStudioBookingWithinHours(studioSettings.operatingHours, bookingDate, startTime, durationMinutes)) {
      throw AppError.conflict('The selected time is outside the studio working hours');
    }
    const endMinute = startMinute + durationMinutes;
    const endTime = `${String(Math.floor(endMinute / 60)).padStart(2, '0')}:${String(endMinute % 60).padStart(2, '0')}`;
    const studioNow = getStudioDateAndTime();
    if (bookingDate < studioNow.date || (bookingDate === studioNow.date && startTime <= studioNow.time)) {
      throw AppError.conflict('The selected date and time have passed');
    }
    for (let occupiedHour = hour; occupiedHour < Math.ceil(endMinute / 60); occupiedHour++) {
      const occupiedStart = `${String(occupiedHour).padStart(2, '0')}:00`;
      const occupiedEnd = `${String(occupiedHour + 1).padStart(2, '0')}:00`;
      const bookedCount = await countBookingsOverlappingHour(client, bookingDate, occupiedStart, occupiedEnd, id);
      if (bookedCount >= studioSettings.hourlyCapacity) throw AppError.conflict(`The ${occupiedStart} booking hour has reached its capacity`);
    }

    const selectedResult = await client.query('SELECT inspiration_id FROM studio_booking_inspirations WHERE booking_id = $1 ORDER BY inspiration_id', [id]);
    const selectedIds = (selectedResult.rows as { inspiration_id: string }[]).map((row) => row.inspiration_id);
    const selectedMoodResult = await client.query('SELECT mood_id FROM studio_booking_moods WHERE booking_id = $1 ORDER BY mood_id', [id]);
    const selectedMoodIds = (selectedMoodResult.rows as { mood_id: string }[]).map((row) => row.mood_id);
    const selectedAddonIds = Array.isArray(draft['pricing_addon_ids']) ? draft['pricing_addon_ids'] as string[] : [];
    const pricingOptionId = (draft['pricing_option_id'] as string | null) ?? null;
    const pricingPackageId = (draft['pricing_package_id'] as string | null) ?? null;
    const catalog = await createBookingCatalogSnapshot(client, serviceId, selectedIds, selectedMoodIds, [],
      pricingOptionId, pricingPackageId, selectedAddonIds);
    for (const item of catalog.items.filter((entry) => entry.itemType === 'inspiration')) {
      await client.query(`UPDATE studio_booking_inspirations SET makeup_price_snapshot = $3
        WHERE booking_id = $1 AND inspiration_id = $2`, [id, item.originalId, item.kind === 'makeup_look' ? item.unitPrice : null]);
    }

    await client.query(`UPDATE studio_bookings SET status = 'pending_review', submitted_at = now(),
      availability_date_id = NULL, availability_slot_id = NULL,
      booking_date = $2::date, booked_start_time = $3::time, booked_end_time = $4::time,
      items = $5::jsonb, booking_total = $6, shoot_cost_snapshot = $6,
      pricing_option_id=$10, pricing_package_id=$11, pricing_addon_ids=$12::jsonb,
      initial_deposit_required = $7, included_photo_allowance_snapshot = $8,
      additional_photo_rate_snapshot = $9, additional_photo_count = 0,
      additional_photo_charges = 0, makeup_start_date = NULL, makeup_start_time = NULL,
      makeup_end_date = NULL, makeup_end_time = NULL WHERE id = $1`,
    [id, bookingDate, startTime, endTime, JSON.stringify(catalog.items), catalog.total,
      calculateStudioDeposit(catalog.total, await getPhotographyDepositPercentage(client)), catalog.includedPhotoAllowance, await getAdditionalPhotoRate(client),
      pricingOptionId, pricingPackageId, JSON.stringify(selectedAddonIds)]);
        await createPendingReferralReward(client,'studio',id);
    const booking = await loadBooking(client, id, customerId, true);
    await client.query('COMMIT');
    return booking;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
