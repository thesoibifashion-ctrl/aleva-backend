import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validateSettingValue } from '../src/controllers/settings.controller.ts';
import { calculateStudioBookingFinancialSummary } from '../src/utils/studio-booking-finance.ts';

const adminRoutes = await readFile(new URL('../src/routes/admin-settings.routes.ts', import.meta.url), 'utf8');
const settingsController = await readFile(new URL('../src/controllers/settings.controller.ts', import.meta.url), 'utf8');
const migration = await readFile(new URL('../src/database/migrations/050_additional_photo_rate_setting.sql', import.meta.url), 'utf8');
const bookingRepository = await readFile(new URL('../src/repositories/studio-booking.repository.ts', import.meta.url), 'utf8');
const galleryRepository = await readFile(new URL('../src/repositories/studio-gallery.repository.ts', import.meta.url), 'utf8');
const galleryRoutes = await readFile(new URL('../src/routes/studio-customer-gallery.routes.ts', import.meta.url), 'utf8');

test('additional photo rate setting is initialized idempotently with the existing Studio default', () => {
  assert.match(migration, /'additionalPhotoRate', '3000', 'payment'/);
  assert.match(migration, /ON CONFLICT \(key\) DO NOTHING/);
});

test('admin rate can be read and updated through admin-protected settings routes', () => {
  assert.match(adminRoutes, /router\.use\(requireAuth\)/);
  assert.match(adminRoutes, /router\.use\(requireRole\('admin', 'super_admin'\)\)/);
  assert.match(adminRoutes, /router\.get\('\/additional-photo-rate'/);
  assert.match(adminRoutes, /router\.patch\('\/:key', updateSetting\)/);
  assert.match(settingsController, /findSettingByKey\('additionalPhotoRate'\)/);
  assert.match(settingsController, /sendSuccess\(res, 'Additional photo rate retrieved', \{ key: setting\.key, value \}\)/);
  assert.equal(validateSettingValue('additionalPhotoRate', '0'), '0');
  assert.equal(validateSettingValue('additionalPhotoRate', '1250.50'), '1250.50');
  assert.throws(() => validateSettingValue('additionalPhotoRate', '-1'), /non-negative monetary amount/);
  assert.throws(() => validateSettingValue('additionalPhotoRate', '1.234'), /non-negative monetary amount/);
  assert.throws(() => validateSettingValue('additionalPhotoRate', true), /non-negative monetary amount/);
});

test('new booking snapshots use the database rate and booking summaries use the saved booking rate', () => {
  assert.match(bookingRepository, /pp\.included_soft_copy_count FROM studio_pricing_packages pp WHERE pp\.id = b\.pricing_package_id/);
  assert.match(bookingRepository, /SELECT value FROM settings WHERE key = 'additionalPhotoRate'/);
  assert.match(bookingRepository, /await getAdditionalPhotoRate\(client\)/);
  assert.match(bookingRepository, /row\['additional_photo_rate_snapshot'\], 0/);
  assert.doesNotMatch(bookingRepository, /configured_additional_photo_rate/);
  assert.match(bookingRepository, /includedPhotoAllowance,\s*additionalPhotoCount:/);
  assert.match(bookingRepository, /additionalPhotoRate,\s*additionalPhotoCharges:/);
});

test('customer gallery detail uses the booking snapshot rate for summaries and selection pricing', () => {
  assert.match(galleryRoutes, /router\.get\('\/:id', getMyStudioGalleryDetails\)/);
  assert.match(galleryRepository, /pp\.included_soft_copy_count, b\.included_photo_allowance_snapshot/);
  assert.doesNotMatch(galleryRepository, /SELECT value FROM settings WHERE key = 'additionalPhotoRate'/);
  assert.match(galleryRepository, /additionalPhotoRate: nonNegativeNumberOr\(row\['additional_photo_rate_snapshot'\], 0\)/);
  assert.match(galleryRepository, /Number\(booking\['additional_photo_rate_snapshot'\]\)/);
  assert.match(galleryRepository, /includedPhotoAllowance: nonNegativeNumberOr/);
  assert.match(galleryRepository, /additionalPhotoRate: nonNegativeNumberOr/);
});

test('current displayed rate does not change totals with already snapshotted additional-photo charges', () => {
  const before = calculateStudioBookingFinancialSummary({
    shootCost: 100_000, includedPhotoAllowance: 10, additionalPhotoCount: 3,
    additionalPhotoRate: 3_000, additionalPhotoCharges: 9_000,
    totalPaidApproved: 20_000, paidShoot: 20_000, paidAdditionalPhotos: 0,
  });
  const after = calculateStudioBookingFinancialSummary({
    shootCost: 100_000, includedPhotoAllowance: 10, additionalPhotoCount: 3,
    additionalPhotoRate: 4_500, additionalPhotoCharges: 9_000,
    totalPaidApproved: 20_000, paidShoot: 20_000, paidAdditionalPhotos: 0,
  });
  assert.equal(after.additionalPhotoRate, 4_500);
  assert.equal(after.totalBookingCost, before.totalBookingCost);
  assert.equal(after.totalOutstanding, before.totalOutstanding);
});
