import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { hasRoleAtLeast } from '../src/utils/authorization.js';
import { isDesignatedSuperAdminEmail, normalizeUserEmail } from '../src/utils/user-roles.js';
import { managedUserListQuerySchema, updateManagedUserRoleSchema } from '../src/validators/user-management.validator.js';

const settingsRoutes = await readFile(new URL('../src/routes/admin-settings.routes.ts', import.meta.url), 'utf8');
const usersController = await readFile(new URL('../src/controllers/user-management.controller.ts', import.meta.url), 'utf8');
const usersRepository = await readFile(new URL('../src/repositories/user-management.repository.ts', import.meta.url), 'utf8');
const provisionScript = await readFile(new URL('../src/scripts/provision-super-admin.ts', import.meta.url), 'utf8');
const profileRepository = await readFile(new URL('../src/repositories/profile.repository.ts', import.meta.url), 'utf8');
const roleMigration = await readFile(new URL('../src/database/migrations/057_staff_role_and_role_change_audit.sql', import.meta.url), 'utf8');

test('designated Super Admin email matching trims and ignores case', () => {
  assert.equal(normalizeUserEmail('  ALEVAstudiosbykamdi@GMAIL.com  '), 'alevastudiosbykamdi@gmail.com');
  assert.equal(isDesignatedSuperAdminEmail(' ALEVAstudiosbykamdi@GMAIL.com '), true);
  assert.equal(isDesignatedSuperAdminEmail('someone@example.com'), false);
});

test('bootstrap only promotes an existing designated profile and records other Super Admin count', () => {
  assert.match(provisionScript, /WHERE lower\(btrim\(email\)\) = lower\(\$1\)/);
  assert.match(provisionScript, /if \(matches\.rows\.length === 0\)/);
  assert.doesNotMatch(provisionScript, /INSERT INTO profiles/);
  assert.match(provisionScript, /roleBefore: profile\.role, roleAfter: 'super_admin'/);
  assert.match(provisionScript, /WHERE role = 'super_admin' AND id <> \$1/);
  assert.match(provisionScript, /change_source\)[\s\S]*VALUES[\s\S]*'bootstrap'/);
  assert.match(roleMigration, /changed_by_profile_id UUID NULL/);
});

test('email PIN and Google account creation continue to use the customer database default', async () => {
  assert.match(profileRepository, /INSERT INTO profiles \(email, password_hash, full_name, avatar_url, google_subject\)/);
  assert.doesNotMatch(profileRepository, /INSERT INTO profiles \([^)]*role/);
  assert.match(roleMigration, /CHECK \(role IN \('customer', 'staff', 'admin', 'super_admin'\)\)/);
  assert.match(await readFile(new URL('../src/database/migrations/001_initial_schema.sql', import.meta.url), 'utf8'), /role\s+VARCHAR\(20\)\s+NOT NULL DEFAULT 'customer'/);
});

test('user management endpoints remain nested in authenticated settings routes and accept all internal roles', () => {
  assert.match(settingsRoutes, /router\.get\('\/users', requireRole\('super_admin'\), listAdminUsers\)/);
  assert.match(settingsRoutes, /router\.patch\('\/users\/:id\/role', requireRole\('super_admin'\), updateAdminUserRole\)/);
  assert.match(settingsRoutes, /router\.get\('\/', listSettings\)/);
  assert.match(settingsRoutes, /router\.patch\('\/:key', updateSetting\)/);
  assert.doesNotMatch(settingsRoutes, /admin\/users/);
  assert.match(usersController, /getManagedUsers\(parsed\.data\)/);
  assert.match(usersController, /updateManagedUserRole\(parsedId\.data\.id, req\.user\.id, parsed\.data\.role\)/);
  assert.deepEqual(['staff', 'admin', 'super_admin'].filter((role) => hasRoleAtLeast(role as 'staff' | 'admin' | 'super_admin', 'super_admin')), ['staff', 'admin', 'super_admin']);
  assert.equal(hasRoleAtLeast('customer', 'super_admin'), false);
});

test('user list supports name/email search, role filter and bounded pagination', () => {
  const parsed = managedUserListQuerySchema.parse({ q: '  Ada  ', role: 'staff', page: '2', pageSize: '50' });
  assert.deepEqual(parsed, { q: 'Ada', role: 'staff', page: 2, pageSize: 50 });
  assert.equal(managedUserListQuerySchema.safeParse({ pageSize: '1000' }).success, false);
  assert.match(usersRepository, /\(full_name ILIKE \$\$\{values\.length\} OR email ILIKE/);
  assert.match(usersRepository, /LIMIT \$\$\{values\.length \+ 1\} OFFSET/);
  assert.match(usersRepository, /const userFields = `id, full_name, email, phone, avatar_url, role, is_active, created_at, updated_at`/);
  assert.doesNotMatch(usersRepository, /password_hash|code_hash|access_token|refresh_token/);
});

test('role updates permit customer, staff and admin but never super_admin', () => {
  for (const role of ['customer', 'staff', 'admin']) {
    assert.equal(updateManagedUserRoleSchema.safeParse({ role }).success, true);
  }
  assert.equal(updateManagedUserRoleSchema.safeParse({ role: 'super_admin' }).success, false);
  assert.match(usersRepository, /isDesignatedSuperAdminEmail\(target\['email'\] as string\)/);
  assert.match(usersRepository, /if \(previousRole === 'super_admin'\)/);
  assert.match(usersRepository, /if \(previousRole === newRole\) return mapUser\(target\)/);
  assert.match(usersRepository, /INSERT INTO profile_role_change_audit/);
  assert.ok(usersRepository.indexOf("if (previousRole === newRole)") < usersRepository.indexOf('INSERT INTO profile_role_change_audit'));
});
