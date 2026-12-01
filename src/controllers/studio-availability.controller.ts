import type { NextFunction, Request, Response } from 'express';
import { HttpStatus } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import {
  availabilityQuerySchema, createAvailabilityBlockSchema, updateAvailabilityBlockSchema,
} from '../validators/studio-availability.validator.js';
import {
  createManagedAvailabilityBlock, getManagedAvailability, getPublicStudioAvailability,
  updateManagedAvailabilityBlock,
} from '../services/studio-availability.service.js';

function parse<T>(result: { success: boolean; data?: T; error?: { issues: Array<{ message: string }> } }): T {
  if (!result.success) throw AppError.badRequest(result.error?.issues[0]?.message ?? 'Invalid request');
  return result.data as T;
}
export async function listPublicStudioAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio availability retrieved', await getPublicStudioAvailability(parse(availabilityQuerySchema.safeParse(req.query)))); } catch (error) { next(error); }
}
export async function listAdminStudioAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Blocked Studio dates retrieved', await getManagedAvailability(parse(availabilityQuerySchema.safeParse(req.query)))); } catch (error) { next(error); }
}
export async function blockAdminAvailabilityDate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio date blocked', await createManagedAvailabilityBlock(parse(createAvailabilityBlockSchema.safeParse(req.body))), HttpStatus.CREATED); } catch (error) { next(error); }
}
export async function updateAdminAvailabilityBlock(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio date block updated', await updateManagedAvailabilityBlock(req.params['id'] as string, parse(updateAvailabilityBlockSchema.safeParse(req.body)))); } catch (error) { next(error); }
}
