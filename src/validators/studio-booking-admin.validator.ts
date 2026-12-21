import { z } from 'zod';

const bookingDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Date must be a valid YYYY-MM-DD date');
export const submittedStudioBookingStatusSchema = z.enum(['pending_review', 'in_progress', 'completed']);
export const updateStudioBookingStatusSchema = z.object({ status: submittedStudioBookingStatusSchema });
export const adminStudioBookingQuerySchema = z.object({
  includeTest: z.enum(['true', 'false']).optional().transform((value) => value === 'true'),
  status: submittedStudioBookingStatusSchema.optional(),
  paymentStatus: z.enum(['unpaid', 'initializing', 'pending', 'pending_approval', 'paid', 'rejected', 'failed']).optional(),
  serviceId: z.string().uuid().optional(),
  date: bookingDateSchema.optional(),
  from: bookingDateSchema.optional(),
  to: bookingDateSchema.optional(),
  q: z.string().trim().max(200).optional(),
}).refine((filter) => filter.from === undefined || filter.to === undefined || filter.from <= filter.to,
  'from must be on or before to');
