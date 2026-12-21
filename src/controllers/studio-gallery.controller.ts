import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/AppError.js';
import { HttpStatus } from '../types/api.types.js';
import { sendSuccess } from '../utils/response.js';
import {
  addManagedStudioGalleryEdit, addManagedStudioGalleryPhotos,
  createManagedStudioGallery, getManagedStudioGalleries, getManagedStudioGallery,
  removeManagedStudioGalleryEdit, removeManagedStudioGalleryPhoto,
  updateManagedStudioGallery, updateManagedStudioGalleryEdit,
} from '../services/studio-gallery.service.js';
import {
  addStudioGalleryPhotosSchema, createStudioBookingGallerySchema, createStudioGalleryEditSchema,
  studioGalleryQuerySchema, updateStudioBookingGallerySchema, updateStudioGalleryEditSchema,
} from '../validators/studio-gallery.validator.js';

export async function listAdminStudioGalleries(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = studioGalleryQuerySchema.safeParse(req.query);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid gallery filters');
    sendSuccess(res, 'Studio galleries retrieved', await getManagedStudioGalleries(parsed.data));
  } catch (error) { next(error); }
}
export async function getAdminStudioGallery(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, 'Studio gallery retrieved', await getManagedStudioGallery(req.params['id'] as string, req.query['includeTest'] === 'true')); } catch (error) { next(error); }
}
export async function createAdminStudioGallery(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createStudioBookingGallerySchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid gallery');
    sendSuccess(res, 'Studio gallery created', await createManagedStudioGallery(parsed.data, req.query['includeTest'] === 'true'), HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function updateAdminStudioGallery(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateStudioBookingGallerySchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid gallery update');
    sendSuccess(res, 'Studio gallery updated', await updateManagedStudioGallery(req.params['id'] as string, parsed.data, req.query['includeTest'] === 'true'));
  } catch (error) { next(error); }
}
export async function addAdminStudioGalleryPhotos(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = addStudioGalleryPhotosSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid photographs');
    sendSuccess(res, 'Original photographs added', await addManagedStudioGalleryPhotos(req.params['id'] as string, parsed.data.photos, req.query['includeTest'] === 'true'), HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function deleteAdminStudioGalleryPhoto(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await removeManagedStudioGalleryPhoto(req.params['id'] as string, req.params['photoId'] as string, req.query['includeTest'] === 'true');
    sendSuccess(res, 'Original photograph removed');
  } catch (error) { next(error); }
}
export async function addAdminStudioGalleryEdit(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createStudioGalleryEditSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid edited photograph');
    sendSuccess(res, 'Edited photograph added', await addManagedStudioGalleryEdit(req.params['id'] as string, parsed.data, req.query['includeTest'] === 'true'), HttpStatus.CREATED);
  } catch (error) { next(error); }
}
export async function updateAdminStudioGalleryEdit(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateStudioGalleryEditSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid edited photograph update');
    sendSuccess(res, 'Edited photograph updated', await updateManagedStudioGalleryEdit(req.params['id'] as string, req.params['editId'] as string, parsed.data, req.query['includeTest'] === 'true'));
  } catch (error) { next(error); }
}
export async function deleteAdminStudioGalleryEdit(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await removeManagedStudioGalleryEdit(req.params['id'] as string, req.params['editId'] as string, req.query['includeTest'] === 'true');
    sendSuccess(res, 'Edited photograph removed');
  } catch (error) { next(error); }
}
