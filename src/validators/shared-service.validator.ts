import { z } from 'zod';

export const sharedServiceTypeSchema = z.enum(['makeup', 'videography', 'rentals']);
const sharedServiceFields = {
  name: z.string().trim().min(1).max(255),
  description: z.string().trim().nullable().optional(),
  startingPrice: z.number().finite().min(0).max(9_999_999_999.99).nullable().optional(),
  durationMinutes: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  images: z.array(z.string().trim().url()).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(2_147_483_647).optional(),
};
const rentalFields = {
  ...sharedServiceFields,
  availableQuantity: z.number().int().positive().max(2_147_483_647),
};
const rentalUpdateFields = {
  ...sharedServiceFields,
  availableQuantity: z.number().int().positive().max(2_147_483_647).optional(),
};
const updateCommonService = z.object(sharedServiceFields).strict().partial();
const updateRentalService = z.object(rentalUpdateFields).strict().partial();
export function createSharedServiceSchemaForType(type: 'makeup' | 'videography' | 'rentals') {
  return type === 'rentals' ? z.object(rentalFields).strict() : z.object(sharedServiceFields).strict();
}
export function updateSharedServiceSchemaForType(type: 'makeup' | 'videography' | 'rentals') {
  return (type === 'rentals' ? updateRentalService : updateCommonService).refine(
    (data) => Object.keys(data).length > 0, 'At least one service field is required',
  );
}
const addonFields = {
  name: z.string().trim().min(1).max(255),
  description: z.string().trim().nullable().optional(),
  price: z.number().finite().min(0).max(9_999_999_999.99),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(2_147_483_647).optional(),
};
export const createSharedServiceAddonSchema = z.object(addonFields).strict();
export const updateSharedServiceAddonSchema = z.object(addonFields).strict().partial()
  .refine((data) => Object.keys(data).length > 0, 'At least one add-on field is required');

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Date must be a valid YYYY-MM-DD date');
const slotShape = {
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  capacity: z.number().int().positive().max(10_000).optional(),
  isOpen: z.boolean().optional(),
};
export const availabilityRangeSchema = z.object({
  from: dateSchema, to: dateSchema, status: z.enum(['open', 'closed', 'all']).optional(),
}).refine((value) => value.from <= value.to, 'from must be on or before to')
  .refine((value) => Date.parse(`${value.to}T00:00:00.000Z`) - Date.parse(`${value.from}T00:00:00.000Z`) < 366 * 86_400_000,
    'Availability queries cannot span more than 366 days');
export const createServiceAvailabilityDateSchema = z.object({
  date: dateSchema, isOpen: z.boolean().optional(), notes: z.string().trim().nullable().optional(),
}).strict();
export const bulkServiceAvailabilityDatesSchema = z.object({
  dates: z.array(z.object({
    date: dateSchema, isOpen: z.boolean().optional(), notes: z.string().trim().nullable().optional(),
  }).strict()).min(1).max(366),
}).strict().superRefine(({ dates }, context) => {
  if (new Set(dates.map((entry) => entry.date)).size !== dates.length) {
    context.addIssue({ code: 'custom', message: 'Availability dates must be unique' });
  }
});
export const updateServiceAvailabilityDateSchema = z.object({
  isOpen: z.boolean().optional(), notes: z.string().trim().nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one availability field is required');
export const createServiceAvailabilitySlotSchema = z.object(slotShape).strict()
  .refine((value) => value.endTime > value.startTime, 'endTime must be later than startTime');
export const updateServiceAvailabilitySlotSchema = z.object(slotShape).strict().partial()
  .refine((value) => Object.keys(value).length > 0, 'At least one slot field is required')
  .refine((value) => value.startTime === undefined || value.endTime === undefined || value.endTime > value.startTime,
    'endTime must be later than startTime');

const uuidList = z.array(z.string().uuid()).max(100).refine((ids) => new Set(ids).size === ids.length, 'addonIds must not contain duplicates');
const commonBooking = {
  serviceId: z.string().uuid(), availabilitySlotId: z.string().uuid().optional(),
  bookingDate: dateSchema.optional(), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  addonIds: uuidList.optional(), notes: z.string().trim().max(5000).nullable().optional(),
};
function hasScheduleOrLegacySlot(value: { availabilitySlotId?: string; bookingDate?: string; startTime?: string }, context: z.RefinementCtx): void {
  if ((value.bookingDate === undefined) !== (value.startTime === undefined)) {
    context.addIssue({ code: 'custom', path: ['bookingDate'], message: 'bookingDate and startTime must be supplied together' });
    return;
  }
  if (!value.availabilitySlotId && value.bookingDate === undefined) {
    context.addIssue({ code: 'custom', path: ['bookingDate'], message: 'bookingDate and startTime are required when availabilitySlotId is not supplied' });
  }
}
export function createSharedServiceBookingSchemaForType(type: 'makeup' | 'videography' | 'rentals') {
  if (type === 'makeup') return z.object({
    ...commonBooking, numberOfPeople: z.number().int().positive().max(1000),
  }).strict().superRefine(hasScheduleOrLegacySlot);
  if (type === 'videography') return z.object({
    ...commonBooking, durationHours: z.number().finite().positive().max(24).multipleOf(0.25),
  }).strict().superRefine(hasScheduleOrLegacySlot);
  return z.object({
    ...commonBooking, startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    bookingDate: dateSchema,
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    rentalQuantity: z.number().int().positive().max(100_000),
  }).strict().refine((input) => input.endTime > input.startTime, 'endTime must be later than startTime');
}
export const sharedServiceTransferSchema = z.object({
  amount: z.number().finite().positive().multipleOf(0.01).optional(),
  receiptUrl: z.string().trim().url(), receiptPublicId: z.string().trim().min(1).max(255),
}).strict();
export const sharedServicePaystackSchema = z.object({
  amount: z.number().finite().positive().multipleOf(0.01).optional(),
}).strict();
export const sharedServicePaymentDecisionSchema = z.discriminatedUnion('paymentStatus', [
  z.object({ paymentStatus: z.literal('paid'), actualAmount: z.number().finite().positive().multipleOf(0.01) }).strict(),
  z.object({ paymentStatus: z.literal('rejected'), paymentRejectionReason: z.string().trim().min(1).max(500) }).strict(),
]);
