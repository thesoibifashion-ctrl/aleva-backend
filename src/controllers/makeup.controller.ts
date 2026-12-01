import type { NextFunction, Request, Response } from 'express';
import { HttpStatus } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import {
  createManagedMakeup, getManagedMakeup, getManagedMakeupById, getPublicMakeup,
  getPublicMakeupBySlug, removeManagedMakeup, updateManagedMakeup,
} from '../services/makeup.service.js';
import { createMakeupSchema, updateMakeupSchema } from '../validators/makeup.validator.js';

export async function listPublicMakeup(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Makeup services retrieved', await getPublicMakeup()); } catch (error) { next(error); }
}
export async function getPublicMakeupItem(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Makeup service retrieved', await getPublicMakeupBySlug(req.params['slug'] as string)); } catch (error) { next(error); }
}
export async function listAdminMakeup(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Makeup services retrieved', await getManagedMakeup()); } catch (error) { next(error); }
}
export async function getAdminMakeup(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Makeup service retrieved', await getManagedMakeupById(req.params['id'] as string)); } catch (error) { next(error); }
}
export async function createAdminMakeup(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createMakeupSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid makeup service');
    sendSuccess(res, 'Makeup service created', await createManagedMakeup(parsed.data), HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function updateAdminMakeup(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateMakeupSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid makeup service');
    sendSuccess(res, 'Makeup service updated', await updateManagedMakeup(req.params['id'] as string, parsed.data));
  } catch (error) { next(error); }
}
export async function deleteAdminMakeup(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { await removeManagedMakeup(req.params['id'] as string); sendSuccess(res, 'Makeup service deleted'); } catch (error) { next(error); }
}
