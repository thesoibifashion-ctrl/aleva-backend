export const USER_ROLES = ['customer', 'staff', 'admin', 'super_admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];
export type AssignableUserRole = Exclude<UserRole, 'super_admin'>;

export const DESIGNATED_SUPER_ADMIN_EMAIL = 'alevastudiosbykamdi@gmail.com';

export function normalizeUserEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isDesignatedSuperAdminEmail(email: string): boolean {
  return normalizeUserEmail(email) === DESIGNATED_SUPER_ADMIN_EMAIL;
}
