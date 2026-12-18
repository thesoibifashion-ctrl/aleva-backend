import { z } from 'zod';
import { USER_ROLES } from '../utils/user-roles.js';

export const managedUserListQuerySchema = z.object({
  q: z.string().trim().max(255).optional(),
  role: z.enum(USER_ROLES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const managedUserIdParamSchema = z.object({ id: z.string().uuid() }).strict();

export const updateManagedUserRoleSchema = z.object({
  role: z.enum(['customer', 'staff', 'admin']),
}).strict();
