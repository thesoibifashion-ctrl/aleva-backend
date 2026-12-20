import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const repository = await readFile(new URL('../src/repositories/studio-assignment.repository.ts', import.meta.url), 'utf8');
const validator = await readFile(new URL('../src/validators/studio-assignment.validator.ts', import.meta.url), 'utf8');
const assignmentRoutes = await readFile(new URL('../src/routes/studio-assignment.routes.ts', import.meta.url), 'utf8');

test('assignment status update fixes the status parameter type in both SET and CASE expressions', () => {
  assert.match(repository, /SET status=\$2::varchar\(20\),completed_at=CASE WHEN \$2::varchar\(20\)='completed'/);
  assert.match(repository, /\[id,status,edited\?\.imageUrl\?\?null,edited\?\.imagePublicId\?\?null\]/);
  assert.match(repository, /return tx\(async c=>/);
});

test('assignment status validation still accepts only in_progress or completed', () => {
  assert.match(validator, /status:z\.enum\(\['in_progress','completed'\]\)/);
  assert.match(validator, /v\.status!=='completed'\|\|!!v\.editedPhoto/);
});

test('assignment assignees may be active staff or admins; inactive and customer roles are excluded', () => {
  assert.match(repository, /role IN \('staff','admin','super_admin'\) AND is_active=true/);
  assert.match(repository, /Assignee must be an active staff member or admin/);
});

test('admin and super admin can submit edits while staff remain limited to their own assignments', () => {
  assert.match(assignmentRoutes, /requireRole\('staff','admin','super_admin'\)/);
  assert.match(repository, /actorRole==='staff'&&prev\.staff\.id!==actor/);
  assert.match(repository, /Staff can only update their own assignments/);
});
