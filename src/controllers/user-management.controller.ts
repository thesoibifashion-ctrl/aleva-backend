import type { NextFunction, Response } from 'express';
import type { MaybeAuthenticatedRequest } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import { getManagedUsers, updateManagedUserRole } from '../services/user-management.service.js';
import { managedUserIdParamSchema, managedUserListQuerySchema, updateManagedUserRoleSchema } from '../validators/user-management.validator.js';

export async function listAdminUsers(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = managedUserListQuerySchema.safeParse(req.query);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid user filters');
    sendSuccess(res, 'Users retrieved', await getManagedUsers(parsed.data));
  } catch (error) { next(error); }
}

export async function updateAdminUserRole(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsedId = managedUserIdParamSchema.safeParse({ id: req.params['id'] });
    if (!parsedId.success) throw AppError.badRequest(parsedId.error.issues[0]?.message ?? 'Invalid user ID');
    const parsed = updateManagedUserRoleSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid user role');
    if (!req.user) throw AppError.unauthorized('Authentication required');
    sendSuccess(res, 'User role updated', await updateManagedUserRole(parsedId.data.id, req.user.id, parsed.data.role));
  } catch (error) { next(error); }
}
