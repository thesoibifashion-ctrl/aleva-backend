import {
  addStudioGalleryPhotos, createStudioGalleryEdit, createStudioGallery,
  deleteStudioGalleryEdit, deleteStudioGalleryPhoto, findStudioGallery,
  findCustomerStudioGallery, listCustomerStudioGalleries, listStudioGalleries,
  replaceCustomerStudioGallerySelections, submitCustomerStudioGallerySelections,
  findCustomerStudioGalleryDraft,
  updateStudioGallery, updateStudioGalleryEdit,
} from '../repositories/studio-gallery.repository.js';
import { AppError } from '../utils/AppError.js';
import type {
  CreateStudioBookingGalleryInput, CreateStudioGalleryEditInput, CreateStudioGalleryPhotoInput,
  StudioGalleryFilters, UpdateStudioBookingGalleryInput, UpdateStudioGalleryEditInput,
} from '../types/studio-gallery.types.js';

function galleryError(error: unknown): never {
  const code = (error as { code?: string } | null)?.code;
  if (code === '23505') throw AppError.conflict('A gallery already exists for this booking or an edited photo is already assigned to that original');
  if (code === '23503') throw AppError.badRequest('The selected booking or original photograph does not exist in this gallery');
  if (code === '23514') throw AppError.conflict('This gallery change conflicts with its submitted selection state');
  if (code === '22P02') throw AppError.notFound('Studio gallery not found');
  throw error;
}
export const getManagedStudioGalleries = (filters: StudioGalleryFilters) => listStudioGalleries(filters);
export const getMyStudioGalleries = (customerId: string) => listCustomerStudioGalleries(customerId);
export async function getMyStudioGalleryDraft(customerId: string, id: string) {
  try {
    const draft = await findCustomerStudioGalleryDraft(id, customerId);
    if (!draft) throw AppError.notFound('Studio gallery not found');
    return draft;
  } catch (error) { return galleryError(error); }
}
export async function getMyStudioGallery(customerId: string, id: string) {
  try {
    const gallery = await findCustomerStudioGallery(id, customerId);
    if (!gallery) throw AppError.notFound('Studio gallery not found');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function replaceMyStudioGallerySelections(customerId: string, id: string, photoIds: string[]) {
  try {
    const gallery = await replaceCustomerStudioGallerySelections(id, customerId, { photoIds });
    if (!gallery) throw AppError.notFound('Studio gallery not found');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function submitMyStudioGallerySelections(customerId: string, id: string) {
  try {
    const gallery = await submitCustomerStudioGallerySelections(id, customerId);
    if (!gallery) throw AppError.notFound('Studio gallery not found');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function getManagedStudioGallery(id: string, includeTest = false) {
  try {
    const gallery = await findStudioGallery(id, includeTest);
    if (!gallery) throw AppError.notFound('Studio gallery not found');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function createManagedStudioGallery(input: CreateStudioBookingGalleryInput, includeTest = false) {
  try {
    const gallery = await createStudioGallery(input, includeTest);
    if (!gallery) throw AppError.notFound('Submitted Studio booking not found');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function updateManagedStudioGallery(id: string, input: UpdateStudioBookingGalleryInput, includeTest = false) {
  try {
    const gallery = await updateStudioGallery(id, input, includeTest);
    if (!gallery) throw AppError.notFound('Studio gallery not found');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function addManagedStudioGalleryPhotos(id: string, photos: CreateStudioGalleryPhotoInput[], includeTest = false) {
  try {
    const gallery = await addStudioGalleryPhotos(id, photos, includeTest);
    if (!gallery) throw AppError.notFound('Studio gallery not found');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function removeManagedStudioGalleryPhoto(galleryId: string, photoId: string, includeTest = false) {
  try {
    if (!await deleteStudioGalleryPhoto(galleryId, photoId, includeTest)) throw AppError.notFound('Original photograph not found in this gallery');
  } catch (error) { return galleryError(error); }
}
export async function addManagedStudioGalleryEdit(galleryId: string, input: CreateStudioGalleryEditInput, includeTest = false) {
  try {
    const gallery = await createStudioGalleryEdit(galleryId, input, includeTest);
    if (!gallery) throw AppError.notFound('Studio gallery not found');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function updateManagedStudioGalleryEdit(galleryId: string, editId: string, input: UpdateStudioGalleryEditInput, includeTest = false) {
  try {
    const gallery = await updateStudioGalleryEdit(galleryId, editId, input, includeTest);
    if (!gallery) throw AppError.notFound('Edited photograph not found in this gallery');
    return gallery;
  } catch (error) { return galleryError(error); }
}
export async function removeManagedStudioGalleryEdit(galleryId: string, editId: string, includeTest = false) {
  try {
    if (!await deleteStudioGalleryEdit(galleryId, editId, includeTest)) throw AppError.notFound('Edited photograph not found in this gallery');
  } catch (error) { return galleryError(error); }
}
