import assert from 'node:assert/strict';
import test from 'node:test';
import { hasRoleAtLeast } from '../src/utils/authorization.js';

test('role hierarchy lets admin and super admin inherit customer actions', () => {
  assert.equal(hasRoleAtLeast('customer', 'customer'), true);
  assert.equal(hasRoleAtLeast('admin', 'customer'), true);
  assert.equal(hasRoleAtLeast('super_admin', 'customer'), true);
});

test('customer remains excluded from admin actions while both elevated roles can access them', () => {
  assert.equal(hasRoleAtLeast('customer', 'admin'), false);
  assert.equal(hasRoleAtLeast('staff', 'admin'), false);
  assert.equal(hasRoleAtLeast('admin', 'admin'), true);
  assert.equal(hasRoleAtLeast('super_admin', 'admin'), true);
});

test('super-admin-only permissions remain restricted to super admins', () => {
  assert.equal(hasRoleAtLeast('customer', 'super_admin'), false);
  assert.equal(hasRoleAtLeast('staff', 'super_admin'), false);
  assert.equal(hasRoleAtLeast('admin', 'super_admin'), false);
  assert.equal(hasRoleAtLeast('super_admin', 'super_admin'), true);
});

test('staff does not inherit customer-only route access', () => {
  assert.equal(hasRoleAtLeast('staff', 'customer'), false);
  assert.equal(hasRoleAtLeast('admin', 'customer'), true);
  assert.equal(hasRoleAtLeast('super_admin', 'customer'), true);
});

test('unknown permission levels fail closed', () => {
  assert.equal(hasRoleAtLeast('super_admin', 'owner'), false);
});
