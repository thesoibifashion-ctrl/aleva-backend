import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { calculateStudioBookingFinancialSummary } from '../src/utils/studio-booking-finance.js';

const repository = await readFile(new URL('../src/repositories/studio-gallery.repository.ts', import.meta.url), 'utf8');

function summary(totalPaidApproved: number, additionalPhotoCharges = 0) {
  return calculateStudioBookingFinancialSummary({
    shootCost: 100_000, includedPhotoAllowance: 10, additionalPhotoCount: 2,
    additionalPhotoRate: 3_000, additionalPhotoCharges,
    totalPaidApproved, paidShoot: Math.min(totalPaidApproved, 100_000),
    paidAdditionalPhotos: Math.max(0, totalPaidApproved - 100_000),
  });
}

test('edited-image access follows the shared fully-paid outstanding calculation', () => {
  assert.equal(summary(100_000).totalOutstanding, 0);
  assert.equal(summary(60_000).totalOutstanding, 40_000);
  assert.equal(summary(0).totalOutstanding, 100_000);
});

test('a bank transfer awaiting admin approval contributes nothing toward unlocking edited images', () => {
  const pendingTransferSummary = summary(0);
  assert.equal(pendingTransferSummary.totalPaidApproved, 0);
  assert.equal(pendingTransferSummary.totalOutstanding, 100_000);
  assert.match(repository, /sp\.payment_status = 'paid'/);
});

test('additional-photo charges are included before edited images unlock', () => {
  assert.equal(summary(100_000, 6_000).totalOutstanding, 6_000);
  assert.equal(summary(106_000, 6_000).totalOutstanding, 0);
});

test('gallery access uses paid payment records, actual received amounts and the shared finance utility', () => {
  assert.match(repository, /SUM\(COALESCE\(sp\.actual_amount, sp\.amount\)\)[\s\S]*sp\.payment_status = 'paid'/);
  assert.match(repository, /calculateStudioBookingFinancialSummary\(/);
  assert.match(repository, /additionalPhotoCharges: row\['additional_photo_charges'\]/);
  assert.match(repository, /customerFinancialSummary\?\.totalOutstanding !== 0/);
  assert.match(repository, /canViewEditedPhotos = !customerId \|\| bookingFinancialSummary\?\.totalOutstanding === 0/);
});

test('customer list and detail endpoints omit edited images and previews while preserving gallery metadata', () => {
  assert.match(repository, /map\(\(row\) => summary\(row, financialSummary\(row\)\)\)/);
  assert.match(repository, /canViewEditedPhotos\s*\?\s*client\.query\([\s\S]*studio_gallery_edits/);
  assert.match(repository, /if \(canViewEditedPhotos\) gallery\.editedPhotos/);
  assert.match(repository, /originalPhotoCount:[\s\S]*editedPhotoCount:[\s\S]*isEdited:/);
});
