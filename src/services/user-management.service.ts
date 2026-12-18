import { listManagedUsers, changeManagedUserRole } from '../repositories/user-management.repository.js';
import { AppError } from '../utils/AppError.js';
import type { ManagedUserList, ManagedUserListQuery, ManagedUser } from '../types/user-management.types.js';
import type { AssignableUserRole } from '../utils/user-roles.js';

export async function getManagedUsers(query: ManagedUserListQuery): Promise<ManagedUserList> {
  return listManagedUsers(query);
}

export async function updateManagedUserRole(userId: string, actorId: string, role: AssignableUserRole): Promise<ManagedUser> {
  const user = await changeManagedUserRole(userId, actorId, role);
  if (!user) throw AppError.notFound('User not found');
  return user;
}
