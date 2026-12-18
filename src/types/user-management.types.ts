import type { ApiSuccess } from './api.types.js';
import type { AssignableUserRole, UserRole } from '../utils/user-roles.js';

export interface ManagedUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedUserListQuery {
  q?: string;
  role?: UserRole;
  page: number;
  pageSize: number;
}

export interface ManagedUserList {
  users: ManagedUser[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export type ManagedUserListResponse = ApiSuccess<ManagedUserList>;
export type ManagedUserResponse = ApiSuccess<ManagedUser>;

export interface UpdateManagedUserRoleInput { role: AssignableUserRole }
