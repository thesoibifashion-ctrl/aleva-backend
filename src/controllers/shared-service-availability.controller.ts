import type { NextFunction, Request, Response } from 'express';
import { HttpStatus } from '../types/api.types.js';
import type { SharedServiceType } from '../types/shared-service.types.js';
import {
  bulkCreateAdminServiceAvailabilityDates, createAdminServiceAvailabilityDate,
  createAdminServiceAvailabilitySlot, deleteAdminServiceAvailabilityDate,
  deleteAdminServiceAvailabilitySlot, getAdminServiceAvailability, getPublicServiceAvailability,
  updateAdminServiceAvailabilityDate, updateAdminServiceAvailabilitySlot,
} from '../services/shared-service-availability.service.js';
import {
  availabilityRangeSchema, bulkServiceAvailabilityDatesSchema, createServiceAvailabilityDateSchema,
  createServiceAvailabilitySlotSchema, sharedServiceTypeParamSchema, updateServiceAvailabilityDateSchema,
  updateServiceAvailabilitySlotSchema,
} from '../validators/shared-service.validator.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import { firstValidationIssueMessage, type ValidationIssue } from '../utils/validation.js';

function parse<T>(result: { success: boolean; data?: T; error?: { issues: ValidationIssue[] } }): T {
  if (!result.success) throw AppError.badRequest(firstValidationIssueMessage(result.error?.issues ?? [], 'Invalid availability request'));
  return result.data as T;
}
function type(req: Request): SharedServiceType {
  return parse(sharedServiceTypeParamSchema.safeParse({ type: req.params['type'] })).type;
}
export async function listPublicSharedAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service availability retrieved', await getPublicServiceAvailability(type(req), req.params['serviceId'] as string, parse(availabilityRangeSchema.safeParse(req.query)))); } catch (error) { next(error); }
}
export async function listAdminSharedAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service availability retrieved', await getAdminServiceAvailability(type(req), req.params['serviceId'] as string, parse(availabilityRangeSchema.safeParse(req.query)))); } catch (error) { next(error); }
}
export async function createAdminSharedAvailabilityDate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service availability date saved', await createAdminServiceAvailabilityDate(type(req), req.params['serviceId'] as string, parse(createServiceAvailabilityDateSchema.safeParse(req.body))), HttpStatus.CREATED); } catch (error) { next(error); }
}
export async function bulkCreateAdminSharedAvailabilityDates(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = parse(bulkServiceAvailabilityDatesSchema.safeParse(req.body));
    sendSuccess(res, 'Service availability dates saved', await bulkCreateAdminServiceAvailabilityDates(type(req), req.params['serviceId'] as string, parsed.dates), HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function updateAdminSharedAvailabilityDate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const updated = await updateAdminServiceAvailabilityDate(type(req), req.params['serviceId'] as string, req.params['dateId'] as string,
      parse(updateServiceAvailabilityDateSchema.safeParse(req.body)));
    sendSuccess(res, 'Service availability date updated', updated);
  } catch (error) { next(error); }
}
export async function deleteAdminSharedAvailabilityDate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { await deleteAdminServiceAvailabilityDate(type(req), req.params['serviceId'] as string, req.params['dateId'] as string); sendSuccess(res, 'Service availability date deleted'); } catch (error) { next(error); }
}
export async function createAdminSharedAvailabilitySlot(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await createAdminServiceAvailabilitySlot(type(req), req.params['serviceId'] as string, req.params['dateId'] as string,
      parse(createServiceAvailabilitySlotSchema.safeParse(req.body)));
    sendSuccess(res, 'Service availability slot created', {}, HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function updateAdminSharedAvailabilitySlot(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await updateAdminServiceAvailabilitySlot(type(req), req.params['serviceId'] as string, req.params['slotId'] as string,
      parse(updateServiceAvailabilitySlotSchema.safeParse(req.body)));
    sendSuccess(res, 'Service availability slot updated');
  } catch (error) { next(error); }
}
export async function deleteAdminSharedAvailabilitySlot(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { await deleteAdminServiceAvailabilitySlot(type(req), req.params['serviceId'] as string, req.params['slotId'] as string); sendSuccess(res, 'Service availability slot deleted'); } catch (error) { next(error); }
}
