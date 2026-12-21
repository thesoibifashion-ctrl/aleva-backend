import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const gallery = await readFile(new URL('../src/repositories/studio-gallery.repository.ts', import.meta.url), 'utf8');
const assignments = await readFile(new URL('../src/repositories/studio-assignment.repository.ts', import.meta.url), 'utf8');
const studioBookings = await readFile(new URL('../src/repositories/studio-booking.repository.ts', import.meta.url), 'utf8');
const sharedBookings = await readFile(new URL('../src/repositories/shared-service-booking.repository.ts', import.meta.url), 'utf8');
const galleryController = await readFile(new URL('../src/controllers/studio-gallery.controller.ts', import.meta.url), 'utf8');
const galleryValidator = await readFile(new URL('../src/validators/studio-gallery.validator.ts', import.meta.url), 'utf8');

test('gallery listing excludes test bookings by default and admin includeTest explicitly restores inspection', () => {
  assert.match(gallery, /filters\.includeTest \? \[\] : \['b\.is_test = false'\]/);
  assert.match(galleryValidator, /includeTest: z\.enum\(\['true', 'false'\]\)/);
  assert.match(galleryController, /req\.query\['includeTest'\] === 'true'/);
});

test('customer gallery detail, draft selection, and selection writes require a real booking', () => {
  assert.match(gallery, /g\.id = \$1 AND b\.is_test = false AND b\.customer_id = \$2 AND g\.status = 'available'/);
  assert.match(gallery, /WHERE g\.id = \$1 AND b\.is_test = false AND b\.customer_id = \$2 FOR UPDATE OF g/);
  assert.match(gallery, /WHERE b\.is_test = false AND b\.customer_id = \$1 AND g\.status = 'available'/);
});

test('edited-photo and assignment reads follow the booking relationship filter', () => {
  assert.match(gallery, /JOIN studio_bookings b ON b\.id=g\.booking_id WHERE g\.id = \$1 .*b\.is_test=false/);
  assert.match(assignments, /JOIN studio_bookings b ON b\.id=g\.booking_id AND b\.is_test=false/);
  assert.match(assignments, /WHERE s\.gallery_id=\$1 AND b\.is_test=false/);
});

test('photography and shared-service customer detail reads hide test bookings, while admin lists default to real bookings', () => {
  assert.match(studioBookings, /\(\$3::boolean OR b\.is_test = false\)/);
  assert.match(studioBookings, /if \(!filters\.includeTest\) clauses\.push\('b\.is_test = false'\)/);
  assert.match(sharedBookings, /if \(!includeTest\) clauses\.push\('b\.is_test = false'\)/);
  assert.match(sharedBookings, /WHERE b\.is_test = false AND b\.customer_id = \$1/);
});
