import { z } from 'zod';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD').refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Date is invalid');

export const availabilityQuerySchema = z.object({
  from: dateSchema,
  to: dateSchema,
}).refine((query) => query.from <= query.to, 'from must be on or before to')
  .refine((query) => Math.floor((Date.parse(`${query.to}T00:00:00.000Z`) - Date.parse(`${query.from}T00:00:00.000Z`)) / 86_400_000) < 366,
    'Availability queries cannot span more than 366 days');

export const createAvailabilityBlockSchema = z.object({
  date: dateSchema,
  notes: z.string().trim().nullable().optional(),
}).strict();

export const updateAvailabilityBlockSchema = z.object({
  isBlocked: z.boolean().optional(),
  notes: z.string().trim().nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required');
