import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { calculateStudioBookingFinancialSummary } from '../src/utils/studio-booking-finance.js';

const repository = await readFile(new URL('../src/repositories/studio-gallery.repository.ts', import.meta.url), 'utf8');
const adminRoutes = await readFile(new URL('../src/routes/admin-studio.routes.ts', import.meta.url), 'utf8');
const galleryRoutes = await readFile(new URL('../src/routes/admin-studio-gallery.routes.ts', import.meta.url), 'utf8');
const gallerySchema = await readFile(new URL('../src/validators/studio-gallery.validator.ts', import.meta.url), 'utf8');
const photoMigration = await readFile(new URL('../src/database/migrations/035_studio_booking_galleries.sql', import.meta.url), 'utf8');

test('admin can add and update edited photos without checking additional-photo payment status', () => {
  const editStart = repository.indexOf('export async function createStudioGalleryEdit');
  const helperStart = repository.indexOf('async function enqueueEditedPhotosReadyIfComplete');
  const editFlows = repository.slice(editStart, helperStart);
  assert.match(editFlows, /assertPhotoSelectionSubmitted\(client, galleryId\)/);
  assert.match(editFlows, /INSERT INTO studio_gallery_edits/);
  assert.match(editFlows, /UPDATE studio_gallery_edits SET/);
  assert.doesNotMatch(editFlows, /Additional-photo charges must be paid before editing begins|paid_additional_photos/);
  assert.doesNotMatch(repository, /assertPhotoChargesSettled|Additional-photo charges must be paid before editing begins/);
});

test('removing the payment guard preserves admin authorization and edited-photo validation', () => {
  assert.match(adminRoutes, /router\.use\(requireAuth\)/);
  assert.match(adminRoutes, /router\.use\(requireRole\('admin', 'super_admin'\)\)/);
  assert.match(galleryRoutes, /router\.post\('\/galleries\/:id\/edits'/);
  assert.match(galleryRoutes, /router\.patch\('\/galleries\/:id\/edits\/:editId'/);
  assert.match(gallerySchema, /createStudioGalleryEditSchema/);
  assert.match(gallerySchema, /Replacing an edited photo requires both imageUrl and imagePublicId/);
  assert.match(photoMigration, /studio_gallery_edits_original_same_gallery_fkey/);
});

test('additional-photo charges remain in the financial summary while customers remain locked until fully paid', () => {
  const partiallyPaid = calculateStudioBookingFinancialSummary({
    shootCost: 100_000, includedPhotoAllowance: 10, additionalPhotoCount: 2,
    additionalPhotoRate: 3_000, additionalPhotoCharges: 6_000,
    totalPaidApproved: 100_000, paidShoot: 100_000, paidAdditionalPhotos: 0,
  });
  assert.equal(partiallyPaid.totalOutstanding, 6_000);
  assert.match(repository, /canViewEditedPhotos = !customerId \|\| bookingFinancialSummary\?\.totalOutstanding === 0/);
  assert.match(repository, /if \(canViewEditedPhotos\) gallery\.editedPhotos/);
  assert.match(repository, /customerFinancialSummary\?\.totalOutstanding !== 0[\s\S]*?\? null/);

  const fullyPaid = calculateStudioBookingFinancialSummary({
    shootCost: 100_000, includedPhotoAllowance: 10, additionalPhotoCount: 2,
    additionalPhotoRate: 3_000, additionalPhotoCharges: 6_000,
    totalPaidApproved: 106_000, paidShoot: 100_000, paidAdditionalPhotos: 6_000,
  });
  assert.equal(fullyPaid.totalOutstanding, 0);
});
