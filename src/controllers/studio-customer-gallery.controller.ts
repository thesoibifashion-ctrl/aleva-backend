import type { NextFunction, Response } from 'express';
import type { MaybeAuthenticatedRequest } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { hasRoleAtLeast } from '../utils/authorization.js';
import { sendSuccess } from '../utils/response.js';
import {
  getMyStudioGalleries, getMyStudioGallery, replaceMyStudioGallerySelections,
  submitMyStudioGallerySelections, getMyStudioGalleryDraft,
} from '../services/studio-gallery.service.js';
import { replaceStudioGallerySelectionsSchema } from '../validators/studio-gallery.validator.js';

function customerId(req: MaybeAuthenticatedRequest): string {
  if (!req.user || !hasRoleAtLeast(req.user.role, 'customer')) throw AppError.unauthorized('Customer authentication required');
  return req.user.id;
}
export async function listMyStudioGalleries(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio galleries retrieved', await getMyStudioGalleries(customerId(req))); } catch (error) { next(error); }
}
export async function getMyStudioGalleryDetails(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio gallery retrieved', await getMyStudioGallery(customerId(req), req.params['id'] as string)); } catch (error) { next(error); }
}
export async function getMyStudioGalleryDraftSelection(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio gallery draft selection retrieved', await getMyStudioGalleryDraft(customerId(req), req.params['id'] as string)); } catch (error) { next(error); }
}
export async function replaceMyStudioGalleryPhotoSelections(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = replaceStudioGallerySelectionsSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid photo selections');
    sendSuccess(res, 'Studio gallery selections updated', await replaceMyStudioGallerySelections(customerId(req), req.params['id'] as string, parsed.data.photoIds));
  } catch (error) { next(error); }
}
export async function submitMyStudioGalleryPhotoSelections(req: MaybeAuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio gallery selections submitted', await submitMyStudioGallerySelections(customerId(req), req.params['id'] as string)); } catch (error) { next(error); }
}
