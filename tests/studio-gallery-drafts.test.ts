import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { replaceStudioGallerySelectionsSchema } from '../src/validators/studio-gallery.validator.js';

const migration = await readFile(new URL('../src/database/migrations/051_studio_gallery_selection_drafts.sql', import.meta.url), 'utf8');
const repository = await readFile(new URL('../src/repositories/studio-gallery.repository.ts', import.meta.url), 'utf8');
const routes = await readFile(new URL('../src/routes/studio-customer-gallery.routes.ts', import.meta.url), 'utf8');
const controller = await readFile(new URL('../src/controllers/studio-customer-gallery.controller.ts', import.meta.url), 'utf8');
const types = await readFile(new URL('../src/types/studio-gallery.types.ts', import.meta.url), 'utf8');

test('draft migration persists empty and populated drafts and preserves existing unsubmitted selections', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS draft_selection_saved_at/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS studio_gallery_photo_drafts/);
  assert.match(migration, /ON CONFLICT \(gallery_id, original_photo_id\) DO NOTHING/);
  assert.match(migration, /g\.selection_submitted_at IS NULL/);
  assert.match(migration, /g\.draft_selection_saved_at,/);
});

test('customer routes expose draft retrieval and use existing replace and submit endpoints behind customer auth', () => {
  assert.match(routes, /router\.use\(requireAuth\)/);
  assert.match(routes, /router\.use\(requireRole\('customer'\)\)/);
  assert.match(routes, /router\.get\('\/:id\/selections\/draft', getMyStudioGalleryDraftSelection\)/);
  assert.match(routes, /router\.put\('\/:id\/selections', replaceMyStudioGalleryPhotoSelections\)/);
  assert.match(routes, /router\.post\('\/:id\/selections\/submit', submitMyStudioGalleryPhotoSelections\)/);
  assert.match(controller, /getMyStudioGalleryDraft\(customerId\(req\)/);
});

test('selection validation accepts long replace-all drafts and supports clearing them', () => {
  const ids = Array.from({ length: 80 }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`);
  assert.equal(replaceStudioGallerySelectionsSchema.safeParse({ photoIds: ids }).success, true);
  assert.equal(replaceStudioGallerySelectionsSchema.safeParse({ photoIds: ids.slice(0, 50) }).success, true);
  assert.equal(replaceStudioGallerySelectionsSchema.safeParse({ photoIds: [] }).success, true);
});

test('saving selections writes only the draft table and final submission snapshots draft before pricing and notification', () => {
  const saveStart = repository.indexOf('export async function replaceCustomerStudioGallerySelections');
  const submitStart = repository.indexOf('export async function submitCustomerStudioGallerySelections');
  const saveFunction = repository.slice(saveStart, submitStart);
  const submitFunction = repository.slice(submitStart, repository.indexOf('export async function createStudioGallery'));
  assert.match(saveFunction, /DELETE FROM studio_gallery_photo_drafts/);
  assert.match(saveFunction, /INSERT INTO studio_gallery_photo_drafts/);
  assert.match(saveFunction, /draft_selection_saved_at = now\(\)/);
  assert.doesNotMatch(saveFunction, /enqueueStudioNotification|studio_gallery_photo_selections/);
  assert.match(submitFunction, /FROM studio_gallery_photo_drafts WHERE gallery_id = \$1/);
  assert.match(submitFunction, /INSERT INTO studio_gallery_photo_selections/);
  assert.ok(submitFunction.indexOf('INSERT INTO studio_gallery_photo_selections') < submitFunction.indexOf('const selectedResult'));
  assert.match(submitFunction, /selection_submitted_at = now\(\)/);
  assert.match(submitFunction, /photo_selections_submitted/);
  assert.match(submitFunction, /if \(galleryRow\['selection_submitted_at'\]\) return findDetail/);
});

test('gallery customer detail distinguishes draft from submitted selection; admin details omit draft state', () => {
  assert.match(repository, /g\.selection_submitted_at IS NOT NULL AND EXISTS/);
  assert.match(repository, /if \(customerId\) gallery\.draftSelection/);
  assert.match(types, /draftSelection\?: CustomerStudioGalleryDraftSelection \| null/);
  assert.match(types, /export interface CustomerStudioGalleryDraftSelection/);
});
