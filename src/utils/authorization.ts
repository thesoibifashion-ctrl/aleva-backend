import type { AuthUser } from '../types/api.types.js';

export type UserRole = AuthUser['role'];

const roleLevel: Record<UserRole, number> = {
  customer: 0,
  admin: 1,
  super_admin: 2,
};

/** A role inherits every permission granted to roles below it. */
export function hasRoleAtLeast(userRole: UserRole, minimumRole: string): boolean {
  if (!Object.hasOwn(roleLevel, minimumRole)) return false;
  return roleLevel[userRole] >= roleLevel[minimumRole as UserRole];
}
