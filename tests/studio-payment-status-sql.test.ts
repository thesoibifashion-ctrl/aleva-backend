import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('studio payment status comparison uses the VARCHAR payment_status type and preserves submitted_at behavior', async () => {
  const source = await readFile(new URL('../src/repositories/studio-booking.repository.ts', import.meta.url), 'utf8');
  assert.match(source, /CASE WHEN \$6::varchar\(20\) = 'pending_approval'::varchar\(20\) THEN now\(\) ELSE NULL END/);
  assert.match(source, /paymentStatus: 'pending_approval', receiptUrl: input\.receiptUrl/);
  assert.match(source, /paymentStatus: 'initializing',/);
});
