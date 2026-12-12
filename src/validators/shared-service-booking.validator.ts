import { z } from 'zod';

export const sharedServiceBookingStatusSchema = z.object({
  status: z.enum(['pending_review', 'in_progress', 'completed', 'cancelled']),
}).strict();
