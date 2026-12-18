import type { UserRole } from './user-roles.js';

const roleLevel: Record<UserRole, number> = {
  // Staff is deliberately below customer so adding the role cannot grant access
  // to routes guarded by requireRole('customer').
  staff: -1,
  customer: 0,
  admin: 1,
  super_admin: 2,
};

/** A role inherits every permission granted to roles below it. */
export function hasRoleAtLeast(userRole: UserRole, minimumRole: string): boolean {
  if (!Object.hasOwn(roleLevel, minimumRole)) return false;
  return roleLevel[userRole] >= roleLevel[minimumRole as UserRole];
}
