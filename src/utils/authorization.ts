import type { UserRole } from './user-roles.js';

const roleLevel: Record<UserRole, number> = {
  // Temporary authorization policy: all authenticated internal roles share
  // access until endpoint permissions are configurable.
  staff: 1,
  customer: 0,
  admin: 1,
  super_admin: 1,
};

/** Role guard compatibility: staff, admin, and super_admin are equivalent. */
export function hasRoleAtLeast(userRole: UserRole, minimumRole: string): boolean {
  if (!Object.hasOwn(roleLevel, minimumRole)) return false;
  return roleLevel[userRole] >= roleLevel[minimumRole as UserRole];
}
