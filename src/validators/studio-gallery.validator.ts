import { z } from 'zod';

const imageFields = {
  imageUrl: z.string().trim().url(),
  imagePublicId: z.string().trim().min(1).max(255),
  originalFileName: z.string().max(1024).nullable().optional(),
  caption: z.string().trim().max(500).nullable().optional(),
};
const galleryStatus = z.enum(['draft', 'available', 'archived']);

export const createStudioBookingGallerySchema = z.object({
  bookingId: z.string().uuid(),
  title: z.string().trim().max(255).nullable().optional(),
});
export const updateStudioBookingGallerySchema = z.object({
  title: z.string().trim().max(255).nullable().optional(),
  status: galleryStatus.optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one gallery field is required');
export const studioGalleryQuerySchema = z.object({
  includeTest: z.enum(['true', 'false']).optional().transform((value) => value === 'true'),
  status: galleryStatus.optional(),
  bookingId: z.string().uuid().optional(),
  q: z.string().trim().max(200).optional(),
});
export const addStudioGalleryPhotosSchema = z.object({
  photos: z.array(z.object({
    ...imageFields,
    sortOrder: z.number().int().min(0).optional(),
  })).min(1).max(200),
});
export const createStudioGalleryEditSchema = z.object({
  ...imageFields,
  originalPhotoId: z.string().uuid().nullable().optional(),
});
export const updateStudioGalleryEditSchema = z.object({
  imageUrl: imageFields.imageUrl.optional(),
  imagePublicId: imageFields.imagePublicId.optional(),
  originalPhotoId: z.string().uuid().nullable().optional(),
  caption: imageFields.caption,
}).refine((value) => Object.keys(value).length > 0, 'At least one edited photo field is required')
  .refine((value) => (value.imageUrl === undefined) === (value.imagePublicId === undefined),
    'Replacing an edited photo requires both imageUrl and imagePublicId');

export const replaceStudioGallerySelectionsSchema = z.object({
  photoIds: z.array(z.string().uuid()).refine((ids) => new Set(ids).size === ids.length,
    'A photograph can only be selected once'),
});
