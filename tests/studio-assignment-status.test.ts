import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const repository = await readFile(new URL('../src/repositories/studio-assignment.repository.ts', import.meta.url), 'utf8');
const validator = await readFile(new URL('../src/validators/studio-assignment.validator.ts', import.meta.url), 'utf8');

test('assignment status update fixes the status parameter type in both SET and CASE expressions', () => {
  assert.match(repository, /SET status=\$2::varchar\(20\),completed_at=CASE WHEN \$2::varchar\(20\)='completed'/);
  assert.match(repository, /\[id,status,edited\?\.imageUrl\?\?null,edited\?\.imagePublicId\?\?null\]/);
  assert.match(repository, /return tx\(async c=>/);
});

test('assignment status validation still accepts only in_progress or completed', () => {
  assert.match(validator, /status:z\.enum\(\['in_progress','completed'\]\)/);
  assert.match(validator, /v\.status!=='completed'\|\|!!v\.editedPhoto/);
});
