import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { enqueueStudioNotification } from './studio-integrations.repository.js';
import type {
  CreateStudioBookingGalleryInput, CreateStudioGalleryEditInput, CreateStudioGalleryPhotoInput,
  CustomerStudioGallerySelectionInput, StudioBookingGallery, StudioBookingGallerySummary, StudioGalleryEdit, StudioGalleryFilters,
  StudioGalleryPhoto, UpdateStudioBookingGalleryInput, UpdateStudioGalleryEditInput,
} from '../types/studio-gallery.types.js';

const gallerySummarySelect = `SELECT g.id, g.booking_id, g.title, g.status, g.selection_submitted_at, g.created_at, g.updated_at,
  b.booking_date, p.id AS customer_id, p.full_name AS customer_name, p.email AS customer_email,
  p.phone AS customer_phone, s.id AS service_id, s.name AS service_name, s.slug AS service_slug,
  b.booked_start_time, b.booked_end_time,
  (SELECT COUNT(*)::int FROM studio_gallery_photos op WHERE op.gallery_id = g.id) AS original_photo_count,
  (SELECT COUNT(*)::int FROM studio_gallery_edits ep WHERE ep.gallery_id = g.id) AS edited_photo_count,
  (SELECT op.image_url FROM studio_gallery_photos op WHERE op.gallery_id = g.id
    ORDER BY op.sort_order, op.created_at, op.id LIMIT 1) AS original_preview_image_url,
  (SELECT ep.image_url FROM studio_gallery_edits ep WHERE ep.gallery_id = g.id
    ORDER BY ep.created_at, ep.id LIMIT 1) AS edited_preview_image_url
  FROM studio_booking_galleries g
  JOIN studio_bookings b ON b.id = g.booking_id AND b.submitted_at IS NOT NULL
  JOIN profiles p ON p.id = b.customer_id
  LEFT JOIN studio_services s ON s.id = b.service_id`;
function dateString(value: unknown): string { return String(value).slice(0, 10); }
function timestamp(value: unknown): string { return new Date(value as string | Date).toISOString(); }
function summary(row: Record<string, unknown>): StudioBookingGallerySummary {
  return {
    id: row['id'] as string, bookingId: row['booking_id'] as string,
    status: row['status'] as StudioBookingGallerySummary['status'], title: (row['title'] as string | null) ?? null,
    selectionSubmittedAt: row['selection_submitted_at'] ? timestamp(row['selection_submitted_at']) : null,
    customer: { id: row['customer_id'] as string, fullName: row['customer_name'] as string, email: row['customer_email'] as string },
    service: row['service_id'] ? { id: row['service_id'] as string, name: row['service_name'] as string } : null,
    bookingDate: dateString(row['booking_date']), createdAt: timestamp(row['created_at']), updatedAt: timestamp(row['updated_at']),
    originalPhotoCount: Number(row['original_photo_count']), editedPhotoCount: Number(row['edited_photo_count']),
    isEdited: Number(row['edited_photo_count']) > 0,
    originalPreview: row['original_preview_image_url'] ? { imageUrl: row['original_preview_image_url'] as string } : null,
    editedPreview: row['edited_preview_image_url'] ? { imageUrl: row['edited_preview_image_url'] as string } : null,
  };
}
function photo(row: Record<string, unknown>): StudioGalleryPhoto {
  return {
    id: row['id'] as string, imageUrl: row['image_url'] as string,
    imagePublicId: row['image_public_id'] as string, caption: (row['caption'] as string | null) ?? null,
    sortOrder: Number(row['sort_order']), isSelected: row['is_selected'] as boolean,
    createdAt: timestamp(row['created_at']), updatedAt: timestamp(row['updated_at']),
  };
}
function edit(row: Record<string, unknown>): StudioGalleryEdit {
  return {
    id: row['id'] as string, originalPhotoId: (row['original_photo_id'] as string | null) ?? null,
    imageUrl: row['image_url'] as string, imagePublicId: row['image_public_id'] as string,
    caption: (row['caption'] as string | null) ?? null, createdAt: timestamp(row['created_at']), updatedAt: timestamp(row['updated_at']),
  };
}
async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function findDetail(client: PoolClient | typeof pool, id: string, customerId?: string): Promise<StudioBookingGallery | null> {
  const result = await client.query(`${gallerySummarySelect} WHERE g.id = $1 ${customerId ? "AND b.customer_id = $2 AND g.status = 'available'" : ''}`, customerId ? [id, customerId] : [id]);
  if (!result.rows[0]) return null;
  const row = result.rows[0] as Record<string, unknown>;
  const [photoResult, editResult] = await Promise.all([
    client.query(`SELECT op.id, op.image_url, op.image_public_id, op.caption, op.sort_order, op.created_at, op.updated_at,
      EXISTS (SELECT 1 FROM studio_gallery_photo_selections sel WHERE sel.gallery_id = op.gallery_id AND sel.original_photo_id = op.id) AS is_selected
      FROM studio_gallery_photos op WHERE op.gallery_id = $1 ORDER BY op.sort_order, op.created_at`, [id]),
    client.query(`SELECT id, original_photo_id, image_url, image_public_id, caption, created_at, updated_at
      FROM studio_gallery_edits WHERE gallery_id = $1 ORDER BY created_at`, [id]),
  ]);
  return {
    ...summary(row),
    customer: { id: row['customer_id'] as string, fullName: row['customer_name'] as string, email: row['customer_email'] as string, phone: (row['customer_phone'] as string | null) ?? null },
    service: row['service_id'] ? { id: row['service_id'] as string, name: row['service_name'] as string, slug: row['service_slug'] as string } : null,
    bookingTime: { startTime: String(row['booked_start_time']).slice(0, 5), endTime: String(row['booked_end_time']).slice(0, 5) },
    originalPhotos: (photoResult.rows as Record<string, unknown>[]).map(photo),
    editedPhotos: (editResult.rows as Record<string, unknown>[]).map(edit),
  };
}
export async function listStudioGalleries(filters: StudioGalleryFilters): Promise<StudioBookingGallerySummary[]> {
  const clauses: string[] = []; const values: unknown[] = [];
  const add = (sql: string, value: unknown) => { values.push(value); clauses.push(sql.replace('?', `$${values.length}`)); };
  if (filters.status) add('g.status = ?', filters.status);
  if (filters.bookingId) add('g.booking_id = ?', filters.bookingId);
  if (filters.q) {
    values.push(`%${filters.q}%`); const p = `$${values.length}`;
    clauses.push(`(g.id::text ILIKE ${p} OR g.booking_id::text ILIKE ${p} OR p.full_name ILIKE ${p} OR p.email ILIKE ${p})`);
  }
  const result = await pool.query(`${gallerySummarySelect} ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
    ORDER BY b.booking_date DESC, g.created_at DESC`, values);
  return (result.rows as Record<string, unknown>[]).map(summary);
}
export async function findStudioGallery(id: string): Promise<StudioBookingGallery | null> { return findDetail(pool, id); }
export async function listCustomerStudioGalleries(customerId: string): Promise<StudioBookingGallerySummary[]> {
  const result = await pool.query(`${gallerySummarySelect}
    WHERE b.customer_id = $1 AND g.status = 'available'
    ORDER BY b.booking_date DESC, g.created_at DESC`, [customerId]);
  return (result.rows as Record<string, unknown>[]).map(summary);
}
export async function findCustomerStudioGallery(id: string, customerId: string): Promise<StudioBookingGallery | null> {
  return findDetail(pool, id, customerId);
}
export async function replaceCustomerStudioGallerySelections(id: string, customerId: string, input: CustomerStudioGallerySelectionInput): Promise<StudioBookingGallery | null> {
  return withTransaction(async (client) => {
    const gallery = await client.query(`SELECT g.id, g.status, g.selection_submitted_at
      FROM studio_booking_galleries g JOIN studio_bookings b ON b.id = g.booking_id
      WHERE g.id = $1 AND b.customer_id = $2 FOR UPDATE OF g`, [id, customerId]);
    if (!gallery.rows[0] || (gallery.rows[0] as Record<string, unknown>)['status'] !== 'available') return null;
    if ((gallery.rows[0] as Record<string, unknown>)['selection_submitted_at']) {
      throw AppError.conflict('Photo selections have already been submitted');
    }
    const uniqueIds = [...new Set(input.photoIds)];
    if (uniqueIds.length) {
      const photos = await client.query('SELECT id FROM studio_gallery_photos WHERE gallery_id = $1 AND id = ANY($2::uuid[])', [id, uniqueIds]);
      if (photos.rows.length !== uniqueIds.length) throw AppError.badRequest('Every selected photograph must belong to this gallery');
    }
    await client.query('DELETE FROM studio_gallery_photo_selections WHERE gallery_id = $1', [id]);
    for (const photoId of uniqueIds) {
      await client.query('INSERT INTO studio_gallery_photo_selections (gallery_id, original_photo_id) VALUES ($1, $2)', [id, photoId]);
    }
    await client.query('UPDATE studio_booking_galleries SET updated_at = now() WHERE id = $1', [id]);
    return findDetail(client, id, customerId);
  });
}
export async function submitCustomerStudioGallerySelections(id: string, customerId: string): Promise<StudioBookingGallery | null> {
  return withTransaction(async (client) => {
    const gallery = await client.query(`SELECT g.id, g.booking_id, g.status, g.selection_submitted_at
      FROM studio_booking_galleries g JOIN studio_bookings b ON b.id = g.booking_id
      WHERE g.id = $1 AND b.customer_id = $2 FOR UPDATE OF g`, [id, customerId]);
    if (!gallery.rows[0] || (gallery.rows[0] as Record<string, unknown>)['status'] !== 'available') return null;
    const galleryRow = gallery.rows[0] as Record<string, unknown>;
    if (galleryRow['selection_submitted_at']) return findDetail(client, id, customerId);
    const bookingId = galleryRow['booking_id'] as string;
    const bookingResult = await client.query(`SELECT shoot_cost_snapshot, included_photo_allowance_snapshot,
        additional_photo_rate_snapshot, items
      FROM studio_bookings WHERE id = $1 FOR UPDATE`, [bookingId]);
    const booking = bookingResult.rows[0] as Record<string, unknown> | undefined;
    if (!booking) return null;
    const selectedResult = await client.query('SELECT COUNT(*)::int AS count FROM studio_gallery_photo_selections WHERE gallery_id = $1', [id]);
    const selectedCount = Number((selectedResult.rows[0] as { count: number }).count);
    const extraCount = Math.max(0, selectedCount - Number(booking['included_photo_allowance_snapshot']));
    const rateCents = Math.round(Number(booking['additional_photo_rate_snapshot']) * 100);
    const charges = Math.round(extraCount * rateCents) / 100;
    const shootCost = Number(booking['shoot_cost_snapshot']);
    const items = Array.isArray(booking['items']) ? booking['items'] as Record<string, unknown>[] : [];
    const billItems = items.filter((item) => item['itemType'] !== 'additional_photos');
    if (extraCount > 0) {
      billItems.push({
        itemType: 'additional_photos', originalId: 'additional-photos', slug: null,
        name: 'Additional edited photographs', description: null, tagline: null,
        imageUrl: null, imagePublicId: null, images: [], kind: null,
        quantity: extraCount, unitPrice: rateCents / 100, subtotal: charges,
        durationMinutes: null, estimatedPhotoCount: null,
      });
    }
    await client.query(`UPDATE studio_bookings SET additional_photo_count = $2,
      additional_photo_charges = $3, booking_total = $4, items = $5::jsonb WHERE id = $1`,
    [bookingId, extraCount, charges, shootCost + charges, JSON.stringify(billItems)]);
    await client.query('UPDATE studio_booking_galleries SET selection_submitted_at = now(), updated_at = now() WHERE id = $1', [id]);
    await enqueueStudioNotification(client, bookingId, 'photo_selections_submitted', id, {}, 'customer_and_admins');
    return findDetail(client, id, customerId);
  });
}
export async function createStudioGallery(input: CreateStudioBookingGalleryInput): Promise<StudioBookingGallery | null> {
  return withTransaction(async (client) => {
    const booking = await client.query('SELECT id FROM studio_bookings WHERE id = $1 AND submitted_at IS NOT NULL FOR SHARE', [input.bookingId]);
    if (!booking.rows.length) return null;
    const inserted = await client.query(`INSERT INTO studio_booking_galleries (booking_id, title)
      VALUES ($1, $2) RETURNING id`, [input.bookingId, input.title ?? null]);
    return findDetail(client, (inserted.rows[0] as { id: string }).id);
  });
}
export async function updateStudioGallery(id: string, input: UpdateStudioBookingGalleryInput): Promise<StudioBookingGallery | null> {
  return withTransaction(async (client) => {
    const current = await client.query('SELECT id, booking_id, status FROM studio_booking_galleries WHERE id = $1 FOR UPDATE', [id]);
    if (!current.rows.length) return null;
    if (input.status === 'available') {
      const count = await client.query('SELECT COUNT(*)::int AS count FROM studio_gallery_photos WHERE gallery_id = $1', [id]);
      if (Number((count.rows[0] as { count: number }).count) === 0) throw AppError.badRequest('Add at least one original photograph before making the gallery available');
    }
    const fields: string[] = []; const values: unknown[] = [];
    if (input.title !== undefined) { values.push(input.title); fields.push(`title = $${values.length}`); }
    if (input.status !== undefined) { values.push(input.status); fields.push(`status = $${values.length}`); }
    if (fields.length) { values.push(id); await client.query(`UPDATE studio_booking_galleries SET ${fields.join(', ')} WHERE id = $${values.length}`, values); }
    const oldStatus = (current.rows[0] as { status: string }).status;
    if (input.status === 'available' && oldStatus !== 'available') {
      await enqueueStudioNotification(client, (current.rows[0] as { booking_id: string }).booking_id,
        'gallery_available', `${id}:${randomUUID()}`);
    }
    return findDetail(client, id);
  });
}
export async function addStudioGalleryPhotos(galleryId: string, photos: CreateStudioGalleryPhotoInput[]): Promise<StudioBookingGallery | null> {
  return withTransaction(async (client) => {
    const gallery = await client.query('SELECT id FROM studio_booking_galleries WHERE id = $1 FOR UPDATE', [galleryId]);
    if (!gallery.rows.length) return null;
    for (let index = 0; index < photos.length; index++) {
      const input = photos[index];
      if (!input) continue;
      await client.query(`INSERT INTO studio_gallery_photos (gallery_id, image_url, image_public_id, caption, sort_order)
        VALUES ($1, $2, $3, $4, $5)`, [galleryId, input.imageUrl, input.imagePublicId, input.caption ?? null, input.sortOrder ?? index]);
    }
    await client.query('UPDATE studio_booking_galleries SET updated_at = now() WHERE id = $1', [galleryId]);
    return findDetail(client, galleryId);
  });
}
export async function deleteStudioGalleryPhoto(galleryId: string, photoId: string): Promise<boolean> {
  return withTransaction(async (client) => {
    const gallery = await client.query('SELECT id FROM studio_booking_galleries WHERE id = $1 FOR UPDATE', [galleryId]);
    if (!gallery.rows.length) return false;
    const result = await client.query('DELETE FROM studio_gallery_photos WHERE gallery_id = $1 AND id = $2 RETURNING id', [galleryId, photoId]);
    if (!result.rows.length) return false;
    const count = await client.query('SELECT COUNT(*)::int AS count FROM studio_gallery_photos WHERE gallery_id = $1', [galleryId]);
    if (Number((count.rows[0] as { count: number }).count) === 0) {
      await client.query("UPDATE studio_booking_galleries SET status = 'draft', updated_at = now() WHERE id = $1 AND status = 'available'", [galleryId]);
    } else {
      await client.query('UPDATE studio_booking_galleries SET updated_at = now() WHERE id = $1', [galleryId]);
    }
    return true;
  });
}
export async function createStudioGalleryEdit(galleryId: string, input: CreateStudioGalleryEditInput): Promise<StudioBookingGallery | null> {
  return withTransaction(async (client) => {
    const gallery = await client.query('SELECT id FROM studio_booking_galleries WHERE id = $1 FOR UPDATE', [galleryId]);
    if (!gallery.rows.length) return null;
    await assertPhotoChargesSettled(client, galleryId);
    await client.query(`INSERT INTO studio_gallery_edits (gallery_id, original_photo_id, image_url, image_public_id, caption)
      VALUES ($1, $2, $3, $4, $5)`, [galleryId, input.originalPhotoId ?? null, input.imageUrl, input.imagePublicId, input.caption ?? null]);
    await enqueueEditedPhotosReadyIfComplete(client, galleryId);
    await client.query('UPDATE studio_booking_galleries SET updated_at = now() WHERE id = $1', [galleryId]);
    return findDetail(client, galleryId);
  });
}
export async function updateStudioGalleryEdit(galleryId: string, editId: string, input: UpdateStudioGalleryEditInput): Promise<StudioBookingGallery | null> {
  return withTransaction(async (client) => {
    const gallery = await client.query('SELECT id FROM studio_booking_galleries WHERE id = $1 FOR UPDATE', [galleryId]);
    if (!gallery.rows.length) return null;
    await assertPhotoChargesSettled(client, galleryId);
    const columns: Record<string, string> = { imageUrl: 'image_url', imagePublicId: 'image_public_id', originalPhotoId: 'original_photo_id', caption: 'caption' };
    const values: unknown[] = []; const updates: string[] = [];
    for (const [key, column] of Object.entries(columns)) {
      const value = input[key as keyof UpdateStudioGalleryEditInput];
      if (value !== undefined) { values.push(value); updates.push(`${column} = $${values.length}`); }
    }
    values.push(galleryId, editId);
    const result = await client.query(`UPDATE studio_gallery_edits SET ${updates.join(', ')}
      WHERE gallery_id = $${values.length - 1} AND id = $${values.length} RETURNING id`, values);
    if (!result.rows.length) return null;
    await enqueueEditedPhotosReadyIfComplete(client, galleryId);
    await client.query('UPDATE studio_booking_galleries SET updated_at = now() WHERE id = $1', [galleryId]);
    return findDetail(client, galleryId);
  });
}

async function enqueueEditedPhotosReadyIfComplete(client: PoolClient, galleryId: string): Promise<void> {
  const result = await client.query(`SELECT g.booking_id,
      (SELECT COUNT(*)::int FROM studio_gallery_photo_selections s WHERE s.gallery_id = g.id) AS selected_count,
      (SELECT COUNT(DISTINCT e.original_photo_id)::int FROM studio_gallery_edits e
        JOIN studio_gallery_photo_selections s ON s.gallery_id = e.gallery_id AND s.original_photo_id = e.original_photo_id
        WHERE e.gallery_id = g.id) AS edited_selected_count
    FROM studio_booking_galleries g WHERE g.id = $1 AND g.selection_submitted_at IS NOT NULL`, [galleryId]);
  const row = result.rows[0] as { booking_id: string; selected_count: number; edited_selected_count: number } | undefined;
  if (row && row.selected_count > 0 && row.edited_selected_count >= row.selected_count) {
    await enqueueStudioNotification(client, row.booking_id, 'edited_photos_ready', galleryId);
  }
}

async function assertPhotoChargesSettled(client: PoolClient, galleryId: string): Promise<void> {
  const result = await client.query(`SELECT g.selection_submitted_at, b.additional_photo_charges,
      COALESCE((SELECT SUM(a.amount) FROM studio_booking_payment_allocations a
        JOIN studio_booking_payments p ON p.id = a.payment_id
        WHERE p.booking_id = b.id AND p.payment_status = 'paid'
          AND a.component = 'additional_photos'), 0) AS paid_additional_photos
    FROM studio_booking_galleries g JOIN studio_bookings b ON b.id = g.booking_id
    WHERE g.id = $1`, [galleryId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw AppError.notFound('Studio gallery not found');
  if (!row['selection_submitted_at']) throw AppError.conflict('Customer photo selections must be submitted before editing begins');
  if (Number(row['paid_additional_photos']) < Number(row['additional_photo_charges'])) {
    throw AppError.conflict('Additional-photo charges must be paid before editing begins');
  }
}
export async function deleteStudioGalleryEdit(galleryId: string, editId: string): Promise<boolean> {
  return withTransaction(async (client) => {
    const gallery = await client.query('SELECT id FROM studio_booking_galleries WHERE id = $1 FOR UPDATE', [galleryId]);
    if (!gallery.rows.length) return false;
    const result = await client.query('DELETE FROM studio_gallery_edits WHERE gallery_id = $1 AND id = $2 RETURNING id', [galleryId, editId]);
    if (!result.rows.length) return false;
    await client.query('UPDATE studio_booking_galleries SET updated_at = now() WHERE id = $1', [galleryId]);
    return true;
  });
}
