import type { Response, NextFunction } from 'express';
import type { MaybeAuthenticatedRequest } from '../types/api.types.js';
import { resolveUserFromToken } from '../services/auth.service.js';
import { AppError } from '../utils/AppError.js';
import { hasRoleAtLeast } from '../utils/authorization.js';

export async function requireAuth(
  req: MaybeAuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
      throw AppError.unauthorized('Missing or malformed Authorization header');
    }

    const token = authHeader.slice(7); // strip "Bearer "

    req.user = await resolveUserFromToken(token);

    next();
  } catch (err) {
    next(err);
  }
}

// Resolves a user when a Bearer token is supplied, but allows unauthenticated
// requests to continue. Use this only on endpoints that explicitly support guests.
export async function optionalAuth(
  req: MaybeAuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      next();
      return;
    }

    if (!authHeader.startsWith('Bearer ')) {
      throw AppError.unauthorized('Missing or malformed Authorization header');
    }

    req.user = await resolveUserFromToken(authHeader.slice(7));
    next();
  } catch (err) {
    next(err);
  }
}

// Role guard — use after requireAuth. Listed roles define the minimum role
// level, so higher roles inherit lower-level permissions.
// Example: requireRole('customer') also allows admin and super_admin.
export function requireRole(...roles: string[]) {
  return (req: MaybeAuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const userRole = req.user?.role;
    if (!userRole || !roles.some((minimumRole) => hasRoleAtLeast(userRole, minimumRole))) {
      next(AppError.forbidden('Insufficient permissions'));
      return;
    }
    next();
  };
}
