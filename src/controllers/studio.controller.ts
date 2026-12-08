import type { NextFunction, Request, Response } from 'express';
import { HttpStatus } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import {
  createStudioInspirationSchema, createStudioMoodSchema, createStudioServiceSchema,
  updateStudioInspirationSchema, updateStudioMoodSchema, updateStudioServiceSchema,
} from '../validators/studio.validator.js';
import {
  createManagedStudioInspiration, createManagedStudioMood, createManagedStudioService,
  getManagedStudioInspirations, getManagedStudioMoods, getManagedStudioService, getManagedStudioServices,
  getPublicStudioMoods, getPublicStudioService, getPublicStudioServices,
  getStudioServiceInspirations, updateManagedStudioInspiration, updateManagedStudioMood,
  updateManagedStudioService,
} from '../services/studio.service.js';

function parsed<T>(result: { success: boolean; data?: T; error?: { issues: Array<{ message: string }> } }): T {
  if (!result.success) throw AppError.badRequest(result.error?.issues[0]?.message ?? 'Invalid request body');
  return result.data as T;
}
export async function listStudioServices(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio services retrieved', await getPublicStudioServices()); } catch (e) { next(e); }
}
export async function getStudioService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio service retrieved', await getPublicStudioService(req.params['slug'] as string)); } catch (e) { next(e); }
}
export async function listServiceInspirations(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio inspirations retrieved', await getStudioServiceInspirations(req.params['slug'] as string)); } catch (e) { next(e); }
}
export async function listStudioMoods(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio moods retrieved', await getPublicStudioMoods()); } catch (e) { next(e); }
}
export async function listAdminStudioServices(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio services retrieved', await getManagedStudioServices()); } catch (e) { next(e); }
}
export async function getAdminStudioService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio service retrieved', await getManagedStudioService(req.params['id'] as string)); } catch (e) { next(e); }
}
export async function createAdminStudioService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio service created', await createManagedStudioService(parsed(createStudioServiceSchema.safeParse(req.body))), HttpStatus.CREATED); } catch (e) { next(e); }
}
export async function updateAdminStudioService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio service updated', await updateManagedStudioService(req.params['id'] as string, parsed(updateStudioServiceSchema.safeParse(req.body)))); } catch (e) { next(e); }
}
export async function listAdminStudioMoods(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio moods retrieved', await getManagedStudioMoods()); } catch (e) { next(e); }
}
export async function createAdminStudioMood(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio mood created', await createManagedStudioMood(parsed(createStudioMoodSchema.safeParse(req.body))), HttpStatus.CREATED); } catch (e) { next(e); }
}
export async function updateAdminStudioMood(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio mood updated', await updateManagedStudioMood(req.params['id'] as string, parsed(updateStudioMoodSchema.safeParse(req.body)))); } catch (e) { next(e); }
}
export async function listAdminStudioInspirations(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio inspirations retrieved', await getManagedStudioInspirations()); } catch (e) { next(e); }
}
export async function createAdminStudioInspiration(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio inspiration created', await createManagedStudioInspiration(parsed(createStudioInspirationSchema.safeParse(req.body))), HttpStatus.CREATED); } catch (e) { next(e); }
}
export async function updateAdminStudioInspiration(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio inspiration updated', await updateManagedStudioInspiration(req.params['id'] as string, parsed(updateStudioInspirationSchema.safeParse(req.body)))); } catch (e) { next(e); }
}
