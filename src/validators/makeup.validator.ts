import { z } from 'zod';

const makeupFields = {
  name: z.string().trim().min(1, 'name is required').max(255),
  description: z.string().trim().nullable().optional(),
  startingPrice: z.number().finite().min(0).max(9_999_999_999.99).nullable().optional(),
  durationMinutes: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  images: z.array(z.string().trim().url('Each image must be a valid URL')).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(2_147_483_647).optional(),
};

export const createMakeupSchema = z.object(makeupFields);
export const updateMakeupSchema = z.object(makeupFields).partial().refine(
  (data) => Object.keys(data).length > 0,
  'At least one makeup field is required',
);
