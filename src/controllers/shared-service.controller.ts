import type { NextFunction, Request, Response } from 'express';
import { HttpStatus } from '../types/api.types.js';
import type { SharedServiceType } from '../types/shared-service.types.js';
import {
  createManagedSharedService, createManagedSharedServiceAddon, deactivateManagedSharedService,
  deleteManagedSharedServiceAddon, getManagedSharedService, getManagedSharedServiceAddons,
  getManagedSharedServices, getPublicSharedService, getPublicSharedServices,
  updateManagedSharedService, updateManagedSharedServiceAddon,
} from '../services/shared-service.service.js';
import {
  createSharedServiceAddonSchema, createSharedServiceSchemaForType, sharedServiceTypeParamSchema,
  sharedServiceSlugParamSchema, updateSharedServiceAddonSchema, updateSharedServiceSchemaForType,
} from '../validators/shared-service.validator.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import { firstValidationIssueMessage, type ValidationIssue } from '../utils/validation.js';

function parse<T>(result: { success: boolean; data?: T; error?: { issues: ValidationIssue[] } }): T {
  if (!result.success) throw AppError.badRequest(firstValidationIssueMessage(result.error?.issues ?? [], 'Invalid service request'));
  return result.data as T;
}
function serviceType(req: Request): SharedServiceType {
  return parse(sharedServiceTypeParamSchema.safeParse({ type: req.params['type'] })).type;
}

export async function listPublicServices(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Services retrieved', await getPublicSharedServices(serviceType(req))); } catch (error) { next(error); }
}
export async function getPublicService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = parse(sharedServiceSlugParamSchema.safeParse({ slug: req.params['slug'] }));
    sendSuccess(res, 'Service retrieved', await getPublicSharedService(serviceType(req), slug));
  } catch (error) { next(error); }
}
export async function listAdminServices(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Services retrieved', await getManagedSharedServices(serviceType(req))); } catch (error) { next(error); }
}
export async function getAdminService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service retrieved', await getManagedSharedService(serviceType(req), req.params['id'] as string)); } catch (error) { next(error); }
}
export async function createAdminService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const type = serviceType(req);
    const parsed = parse(createSharedServiceSchemaForType(type).safeParse(req.body));
    sendSuccess(res, 'Service created', await createManagedSharedService(type, parsed), HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function updateAdminService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const type = serviceType(req);
    const parsed = parse(updateSharedServiceSchemaForType(type).safeParse(req.body));
    sendSuccess(res, 'Service updated', await updateManagedSharedService(type, req.params['id'] as string, parsed));
  } catch (error) { next(error); }
}
export async function deactivateAdminService(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { await deactivateManagedSharedService(serviceType(req), req.params['id'] as string); sendSuccess(res, 'Service deactivated'); } catch (error) { next(error); }
}
export async function listAdminServiceAddons(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Service add-ons retrieved', await getManagedSharedServiceAddons(serviceType(req), req.params['serviceId'] as string)); } catch (error) { next(error); }
}
export async function createAdminServiceAddon(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = parse(createSharedServiceAddonSchema.safeParse(req.body));
    sendSuccess(res, 'Service add-on created', await createManagedSharedServiceAddon(
      serviceType(req), req.params['serviceId'] as string, parsed,
    ), HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function updateAdminServiceAddon(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = parse(updateSharedServiceAddonSchema.safeParse(req.body));
    sendSuccess(res, 'Service add-on updated', await updateManagedSharedServiceAddon(
      serviceType(req), req.params['serviceId'] as string, req.params['addonId'] as string, parsed,
    ));
  } catch (error) { next(error); }
}
export async function deleteAdminServiceAddon(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await deleteManagedSharedServiceAddon(serviceType(req), req.params['serviceId'] as string, req.params['addonId'] as string);
    sendSuccess(res, 'Service add-on deleted');
  } catch (error) { next(error); }
}
