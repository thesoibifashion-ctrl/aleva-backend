import { z } from 'zod';

const bookingDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'bookingDate must be a valid YYYY-MM-DD date');
const bookingStartTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'bookedStartTime must use 24-hour HH:mm format');
const uniqueUuidArray = z.array(z.string().uuid()).max(100).default([])
  .refine((ids) => new Set(ids).size === ids.length, 'IDs must not contain duplicates');

export const createDirectStudioBookingSchema = z.object({
  isTest: z.boolean().optional(),
  paymentMethod: z.enum(['bank_transfer', 'paystack']).optional(),
  paymentAmount: z.number().finite().optional(),
  serviceId: z.string().uuid(),
  inspirationIds: uniqueUuidArray,
  moodIds: uniqueUuidArray,
  makeupServiceIds: uniqueUuidArray,
  pricingOptionId: z.string().uuid().optional(),
  pricingPackageId: z.string().uuid().optional(),
  pricingAddonIds: uniqueUuidArray.optional(),
  bookingDate: bookingDateSchema,
  bookedStartTime: bookingStartTimeSchema,
  preferredLocation: z.string().trim().min(1).max(2000),
  numberOfPeople: z.number().int().positive(),
  email: z.string().trim().email().max(255).optional(),
  phoneNumber: z.string().trim().min(1).max(50).optional(),
  specialRequests: z.string().trim().max(10_000).nullable().optional(),
  additionalNotes: z.string().trim().max(10_000).nullable().optional(),
}).superRefine((value, context) => {
  if (value.paymentMethod !== 'paystack') return;
  if (value.paymentAmount === undefined) {
    context.addIssue({ code: 'custom', path: ['paymentAmount'], message: 'paymentAmount is required for Paystack payments' });
  } else if (value.paymentAmount <= 0 || Math.abs(value.paymentAmount * 100 - Math.round(value.paymentAmount * 100)) > 1e-7) {
    context.addIssue({ code: 'custom', path: ['paymentAmount'], message: 'paymentAmount must be a positive amount with at most two decimal places' });
  }
});

export const updateSubmittedStudioBookingSchema = z.object({
  serviceId: z.string().uuid().optional(),
  inspirationIds: uniqueUuidArray.optional(),
  moodIds: uniqueUuidArray.optional(),
  makeupServiceIds: uniqueUuidArray.optional(),
  pricingOptionId: z.string().uuid().nullable().optional(),
  pricingPackageId: z.string().uuid().nullable().optional(),
  pricingAddonIds: uniqueUuidArray.optional(),
  bookingDate: bookingDateSchema.optional(),
  bookedStartTime: bookingStartTimeSchema.optional(),
  preferredLocation: z.string().trim().min(1).max(2000).optional(),
  numberOfPeople: z.number().int().positive().optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
  specialRequests: z.string().trim().max(10_000).nullable().optional(),
  additionalNotes: z.string().trim().max(10_000).nullable().optional(),
  email: z.string().trim().email().max(255).optional(),
  phoneNumber: z.string().trim().min(1).max(50).optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one booking field is required')
  .refine((value) => value.notes === undefined || value.additionalNotes === undefined,
    'Use notes or additionalNotes, not both');

export const submitStudioBookingPaymentProofSchema = z.object({
  amount: z.number().finite().positive().multipleOf(0.01).optional(),
  receiptUrl: z.string().trim().url('receiptUrl must be a valid URL'),
  receiptPublicId: z.string().trim().min(1).max(255),
});
export const initializeStudioPaystackPaymentSchema = z.object({
  amount: z.number().finite().positive().multipleOf(0.01).optional(),
});

export const studioBookingPaymentDecisionSchema = z.discriminatedUnion('paymentStatus', [
  z.object({ paymentStatus: z.literal('paid'), paymentId: z.string().uuid().optional(), actualAmount: z.number().finite().positive().multipleOf(0.01) }),
  z.object({
    paymentStatus: z.literal('rejected'),
    paymentId: z.string().uuid().optional(),
    paymentRejectionReason: z.string().trim().min(1).max(500),
  }),
]);

export const updateStudioBookingDraftSchema = z.object({
  isTest: z.boolean().optional(),
  serviceId: z.string().uuid().nullable().optional(),
  bookingDate: bookingDateSchema.nullable().optional(),
  bookedStartTime: bookingStartTimeSchema.nullable().optional(),
  availabilityDateId: z.string().uuid().nullable().optional(),
  availabilitySlotId: z.string().uuid().nullable().optional(),
  inspirationIds: z.array(z.string().uuid()).max(100).optional(),
  moodIds: uniqueUuidArray.optional(),
  pricingOptionId: z.string().uuid().nullable().optional(),
  pricingPackageId: z.string().uuid().nullable().optional(),
  pricingAddonIds: uniqueUuidArray.optional(),
  preferredLocation: z.string().trim().max(2000).nullable().optional(),
  numberOfPeople: z.number().int().positive().nullable().optional(),
  specialRequests: z.string().trim().max(10_000).nullable().optional(),
  additionalNotes: z.string().trim().max(10_000).nullable().optional(),
  email: z.string().trim().email().max(255).optional(),
  phoneNumber: z.string().trim().min(1).max(50).optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one booking field is required')
  .refine((value) => !(
    (value.bookingDate !== undefined || value.bookedStartTime !== undefined) &&
    (value.availabilityDateId !== undefined || value.availabilitySlotId !== undefined)
  ), 'Use bookingDate/bookedStartTime or legacy availability IDs, not both');
