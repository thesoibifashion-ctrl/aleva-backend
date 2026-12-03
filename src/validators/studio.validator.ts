import { z } from 'zod';

const nullableNonNegative = z.number().finite().min(0).nullable().optional();
const nullablePositiveInt = z.number().int().positive().nullable().optional();
const serviceMood = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  imageUrl: z.string().url().nullable(),
  additionalPrice: z.number().finite().min(0).nullable(),
});
const serviceMoods = z.array(serviceMood).superRefine((moods, ctx) => {
  const ids = moods.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'Mood IDs must be unique' });
});

export const createStudioServiceSchema = z.object({
  name: z.string().trim().min(1).max(255),
  slug: z.string().trim().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().nullable().optional(),
  tagline: z.string().trim().max(500).nullable().optional(),
  startingPrice: nullableNonNegative,
  durationMinutes: nullablePositiveInt,
  estimatedPhotoCount: z.number().int().min(0).nullable().optional(),
  includedPhotoCount: z.number().int().min(0).optional(),
  coverImageUrl: z.string().url().nullable().optional(),
  coverImagePublicId: z.string().trim().max(255).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
  moods: serviceMoods.optional(),
});
export const updateStudioServiceSchema = createStudioServiceSchema.partial().refine((v) => Object.keys(v).length > 0);

export const createStudioMoodSchema = z.object({
  name: z.string().trim().min(1).max(255),
  slug: z.string().trim().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
  additionalPrice: nullableNonNegative,
  isActive: z.boolean().optional(),
});
export const updateStudioMoodSchema = createStudioMoodSchema.partial().refine((v) => Object.keys(v).length > 0);

export const createStudioInspirationSchema = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().nullable().optional(),
  imageUrl: z.string().url(),
  imagePublicId: z.string().trim().min(1).max(255),
  kind: z.enum(['photo_inspiration', 'makeup_look']).optional(),
  price: nullableNonNegative,
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
  serviceIds: z.array(z.string().uuid()).min(1),
  moodIds: z.array(z.string().uuid()).optional(),
}).refine((v) => v.kind === 'makeup_look' || v.price == null, 'Only makeup looks can have a price');
export const updateStudioInspirationSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().nullable().optional(),
  imageUrl: z.string().url().optional(),
  imagePublicId: z.string().trim().min(1).max(255).optional(),
  kind: z.enum(['photo_inspiration', 'makeup_look']).optional(),
  price: nullableNonNegative,
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
  serviceIds: z.array(z.string().uuid()).min(1).optional(),
  moodIds: z.array(z.string().uuid()).optional(),
}).refine((v) => Object.keys(v).length > 0)
  .refine((v) => v.kind !== 'photo_inspiration' || v.price == null, 'Only makeup looks can have a price');
