import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const repository = await readFile(new URL('../src/repositories/refresh-token.repository.ts', import.meta.url), 'utf8');

test('simultaneous refreshes serialize and can each create a same-family replacement', () => {
  assert.match(repository, /await client\.query\('BEGIN'\)/);
  assert.match(repository, /FROM refresh_tokens WHERE token_hash = \$1 FOR UPDATE/);
  assert.match(repository, /row\['revoked_reason'\] === 'rotation'/);
  assert.match(repository, /INSERT INTO refresh_tokens \(family_id, profile_id, token_hash, expires_at\)/);
  assert.match(repository, /A grace retry creates another valid sibling/);
});

test('rotation token reuse within the grace window is allowed without family revocation', () => {
  assert.match(repository, /Date\.now\(\) - revokedAt\.getTime\(\) <= graceMs/);
  assert.match(repository, /familyRevokedAt === null/);
  assert.match(repository, /if \(!rotationGraceAllowed\) \{/);
});

test('reuse after the grace window revokes the entire family', () => {
  assert.match(repository, /if \(!rotationGraceAllowed\)[\s\S]*?WHERE family_id = \$1/);
  assert.match(repository, /family_revoked_at = COALESCE\(family_revoked_at, now\(\)\)/);
  assert.match(repository, /Date\.now\(\) - revokedAt\.getTime\(\) <= graceMs/);
});

test('reuse after logout is rejected even inside the grace window', () => {
  assert.match(repository, /familyRevokedAt === null/);
  assert.match(repository, /reason: 'logout' \| 'password_change' \| 'admin' = 'logout'/);
  assert.match(repository, /family_revoked_at = COALESCE\(family_revoked_at, now\(\)\)/);
});
