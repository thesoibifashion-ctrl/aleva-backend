import { z } from 'zod';

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must use HH:mm format');
const dayScheduleSchema = z.object({
  isOpen: z.boolean(),
  openingTime: timeSchema,
  closingTime: timeSchema,
}).strict().superRefine((day, context) => {
  if (day.closingTime <= day.openingTime) {
    context.addIssue({ code: 'custom', path: ['closingTime'], message: 'Closing time must be later than opening time' });
  }
});

export const studioOperatingHoursSchema = z.object({
  monday: dayScheduleSchema,
  tuesday: dayScheduleSchema,
  wednesday: dayScheduleSchema,
  thursday: dayScheduleSchema,
  friday: dayScheduleSchema,
  saturday: dayScheduleSchema,
  sunday: dayScheduleSchema,
}).strict();

export const studioHourlyCapacitySchema = z.number().int().positive();

export const photographyDepositPercentageSchema = z.string().trim()
  .regex(/^(?:\d+\.?\d*|\.\d+)$/, 'photography_deposit_percentage must be a number between 0 and 100')
  .transform(Number)
  .refine((value) => Number.isFinite(value) && value > 0 && value <= 100,
    'photography_deposit_percentage must be greater than 0 and no greater than 100');

export type StudioOperatingHours = z.infer<typeof studioOperatingHoursSchema>;
export type StudioDayName = keyof StudioOperatingHours;
