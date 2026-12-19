import assert from 'node:assert/strict';
import test from 'node:test';
import { requireRole } from '../src/middleware/auth.js';
import type { MaybeAuthenticatedRequest } from '../src/types/api.types.js';
import { hasRoleAtLeast } from '../src/utils/authorization.js';

test('staff, admin, and super admin are treated equally for protected endpoints', () => {
  assert.equal(hasRoleAtLeast('customer', 'customer'), true);
  for (const role of ['staff', 'admin', 'super_admin'] as const) {
    assert.equal(hasRoleAtLeast(role, 'customer'), true);
    assert.equal(hasRoleAtLeast(role, 'staff'), true);
    assert.equal(hasRoleAtLeast(role, 'admin'), true);
    assert.equal(hasRoleAtLeast(role, 'super_admin'), true);
  }
});

test('customer does not gain access to elevated endpoints', () => {
  assert.equal(hasRoleAtLeast('customer', 'staff'), false);
  assert.equal(hasRoleAtLeast('customer', 'admin'), false);
  assert.equal(hasRoleAtLeast('customer', 'super_admin'), false);
});

test('unknown permission levels fail closed', () => {
  assert.equal(hasRoleAtLeast('super_admin', 'owner'), false);
});

test('route role guards accept each authenticated internal role for every existing role threshold', () => {
  for (const role of ['staff', 'admin', 'super_admin'] as const) {
    for (const threshold of ['customer', 'staff', 'admin', 'super_admin']) {
      let error: unknown = new Error('guard did not continue');
      const next = (value?: unknown) => { error = value; };
      requireRole(threshold)(
        { user: { role } } as MaybeAuthenticatedRequest,
        {} as never,
        next,
      );
      assert.equal(error, undefined, `${role} should pass requireRole('${threshold}')`);
    }
  }
});

test('role guards still reject requests without an authenticated user', () => {
  let error: unknown;
  requireRole('admin')({} as MaybeAuthenticatedRequest, {} as never, (value) => { error = value; });
  assert.ok(error instanceof Error);
});
