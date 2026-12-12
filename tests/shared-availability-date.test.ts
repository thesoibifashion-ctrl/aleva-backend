import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { formatSharedAvailabilityDate } from '../src/utils/shared-availability-date.js';

const repository = await readFile(new URL('../src/repositories/shared-service-availability.repository.ts', import.meta.url), 'utf8');
const controller = await readFile(new URL('../src/controllers/shared-service-availability.controller.ts', import.meta.url), 'utf8');
const validator = await readFile(new URL('../src/validators/shared-service.validator.ts', import.meta.url), 'utf8');

test('shared availability dates serialize as zero-padded YYYY-MM-DD for list and date-write responses', () => {
  assert.equal(formatSharedAvailabilityDate('2026-12-12'), '2026-12-12');
  assert.match(repository, /date: formatSharedAvailabilityDate\(row\['availability_date'\]\)/);
  assert.match(repository, /formatSharedAvailabilityDate\(row\['availability_date'\]\)/g);
  assert.match(repository, /to_char\(d\.availability_date, 'YYYY-MM-DD'\) AS availability_date/);
  assert.match(repository, /to_char\(availability_date, 'YYYY-MM-DD'\) AS availability_date/);
  assert.match(repository, /RETURNING to_char\(availability_date, 'YYYY-MM-DD'\) AS date/);
  assert.match(controller, /sendSuccess\(res, 'Service availability date updated', updated\)/);
  assert.throws(() => formatSharedAvailabilityDate('12-12-2026'), RangeError);
  assert.throws(() => formatSharedAvailabilityDate(new Date('2026-12-12T00:00:00.000Z')), RangeError);
});

test('availability filtering and date request payloads remain ISO YYYY-MM-DD values', () => {
  assert.match(repository, /availability_date BETWEEN \$3::date AND \$4::date/);
  assert.match(repository, /\[type, serviceId, filter\.from, filter\.to\]/);
  assert.match(validator, /const dateSchema = z\.string\(\)\.regex\(\/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\//);
});
