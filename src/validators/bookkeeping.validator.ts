import { z } from 'zod';
import { toPostgresDate } from '../utils/bookkeeping-date.js';

export const bookkeepingDateSchema = z.string().transform((value, ctx) => {
  const normalized = toPostgresDate(value);
  if (!normalized) {
    ctx.addIssue({ code: 'custom', message: 'Date must be a valid YYYY-MM-DD date' });
    return z.NEVER;
  }
  return normalized;
});
const date = bookkeepingDateSchema;
const amount = z.number().finite().positive().max(9_999_999_999.99).multipleOf(0.01);
const paymentMethod = z.enum(['cash', 'bank_transfer', 'paystack', 'card', 'other']);
const serviceCategory = z.enum(['photography', 'makeup', 'videography', 'rentals', 'other_income']);
const serviceCostCategory = z.enum(['photography', 'makeup', 'videography', 'rentals', 'other']);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const bookkeepingRangeSchema = z.object({ from: date.optional(), to: date.optional() }).strict();
export const manualIncomeSchema = z.object({
  customerName: z.string().trim().min(1).max(255), customerEmail: z.string().trim().email().max(255).nullable().optional(),
  customerPhone: optionalText(50), serviceCategory, description: z.string().trim().min(1).max(5000),
  totalAmount: amount, amountReceived: z.number().finite().min(0).max(9_999_999_999.99).multipleOf(0.01).default(0),
  paymentMethod: paymentMethod.optional(), financialAccountId: z.string().uuid().optional(), paymentDate: date.optional(),
  paymentReference: optionalText(255), incomeDate: date, notes: optionalText(10_000),
}).strict().superRefine((value, ctx) => {
  if (value.amountReceived > 0 && (!value.paymentMethod || !value.financialAccountId)) {
    ctx.addIssue({ code: 'custom', path: ['paymentMethod'], message: 'Initial receipt requires a payment method and financial account' });
  }
  if (value.amountReceived > value.totalAmount) ctx.addIssue({ code: 'custom', path: ['amountReceived'], message: 'Amount received cannot exceed total amount' });
});
export const manualIncomeUpdateSchema = z.object({
  customerName: z.string().trim().min(1).max(255).optional(), customerEmail: z.string().trim().email().max(255).nullable().optional(),
  customerPhone: optionalText(50), serviceCategory: serviceCategory.optional(), description: z.string().trim().min(1).max(5000).optional(),
  totalAmount: amount.optional(), incomeDate: date.optional(), notes: optionalText(10_000),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export const incomePaymentSchema = z.object({
  amount, paidOn: date, paymentMethod, financialAccountId: z.string().uuid(), reference: optionalText(255),
}).strict();
export const expenseSchema = z.object({
  categoryId: z.string().uuid(), description: z.string().trim().min(1).max(5000), totalAmount: amount,
  amountPaid: z.number().finite().min(0).max(9_999_999_999.99).multipleOf(0.01).default(0), expenseDate: date,
  vendorId: z.string().uuid().nullable().optional(), serviceCategory: serviceCostCategory.nullable().optional(),
  notes: optionalText(10_000), receiptUrl: z.string().trim().url().nullable().optional(),
  paymentMethod: paymentMethod.optional(), financialAccountId: z.string().uuid().optional(), paymentDate: date.optional(),
  paymentReference: optionalText(255),
}).strict().superRefine((value, ctx) => {
  if (value.amountPaid > 0 && (!value.paymentMethod || !value.financialAccountId)) {
    ctx.addIssue({ code: 'custom', path: ['paymentMethod'], message: 'Initial payment requires a payment method and financial account' });
  }
  if (value.amountPaid > value.totalAmount) ctx.addIssue({ code: 'custom', path: ['amountPaid'], message: 'Amount paid cannot exceed total amount' });
});
export const expenseUpdateSchema = z.object({
  categoryId: z.string().uuid().optional(), description: z.string().trim().min(1).max(5000).optional(), totalAmount: amount.optional(),
  expenseDate: date.optional(), dueDate: date.nullable().optional(), vendorId: z.string().uuid().nullable().optional(),
  serviceCategory: serviceCostCategory.nullable().optional(), notes: optionalText(10_000), receiptUrl: z.string().trim().url().nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export const expensePaymentSchema = z.object({
  amount, paidOn: date, paymentMethod, financialAccountId: z.string().uuid(), reference: optionalText(255),
  proofUrl: z.string().trim().url().nullable().optional(),
}).strict();
export const refundSchema = z.object({
  bookingType: z.enum(['studio', 'shared_service']), bookingId: z.string().uuid(), sourcePaymentId: z.string().uuid().nullable().optional(),
  amount: amount.optional(), reason: z.string().trim().min(1).max(5000),
}).strict();
export const bookingRefundRequestSchema = z.object({ reason: z.string().trim().min(1).max(5000) }).strict();
export const refundPaymentSchema = z.object({
  amount, refundDate: date, paymentMethod, financialAccountId: z.string().uuid(),
  sourcePaymentId: z.string().uuid().optional(), proofUrl: z.string().trim().url().nullable().optional(),
}).strict();
export const refundDecisionSchema = z.object({ reason: z.string().trim().min(1).max(2000).optional() }).strict();
export const refundRejectionSchema = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();
export const vendorSchema = z.object({
  name: z.string().trim().min(1).max(255), contactPerson: optionalText(255), phone: optionalText(50),
  email: z.string().trim().email().max(255).nullable().optional(), address: optionalText(5000), notes: optionalText(10_000), isActive: z.boolean().optional(),
}).strict();
export const accountSchema = z.object({
  name: z.string().trim().min(1).max(255), accountType: z.enum(['bank', 'cash', 'paystack', 'other']),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase()).default('NGN'),
  notes: optionalText(10_000), isActive: z.boolean().optional(),
}).strict();
export const transferSchema = z.object({
  fromAccountId: z.string().uuid(), toAccountId: z.string().uuid(), amount, transferDate: date,
  reference: optionalText(255), notes: optionalText(10_000),
}).strict().refine((value) => value.fromAccountId !== value.toAccountId, 'Transfer accounts must be different');
export const budgetSchema = z.object({
  name: z.string().trim().min(1).max(255), categoryId: z.string().uuid(), amount,
  startDate: date, endDate: date, periodType: z.enum(['monthly', 'yearly', 'custom']), notes: optionalText(10_000),
}).strict().superRefine((value, ctx) => {
  if (value.startDate && value.endDate && value.endDate < value.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date must be on or after start date' });
  if (value.periodType === 'monthly' && value.startDate && value.endDate && (value.startDate.slice(0, 7) !== value.endDate.slice(0, 7) || !value.startDate.endsWith('-01'))) {
    ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Monthly budgets must cover one full calendar month' });
  }
  if (value.periodType === 'monthly' && value.endDate) {
    const end = new Date(`${value.endDate}T00:00:00.000Z`);
    const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    if (value.endDate !== lastDay) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Monthly budgets must end on the last day of the month' });
  }
  if (value.periodType === 'yearly' && value.startDate && value.endDate && (!value.startDate.endsWith('-01-01') || !value.endDate.endsWith('-12-31') || value.startDate.slice(0, 4) !== value.endDate.slice(0, 4))) {
    ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Yearly budgets must cover one full calendar year' });
  }
});
export const recurringBillSchema = z.object({
  name: z.string().trim().min(1).max(255), categoryId: z.string().uuid(), vendorId: z.string().uuid().nullable().optional(),
  amount, frequency: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']), nextDueDate: date, startDate: date,
  endDate: date.nullable().optional(), notes: optionalText(10_000), isActive: z.boolean().optional(),
}).strict().refine((value) => !value.endDate || value.endDate >= value.startDate, { path: ['endDate'], message: 'End date must be on or after start date' });
export const updateSchema = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) => schema.partial().strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export const idempotencyKeySchema = z.string().trim().min(1).max(120);
export type ServiceCategory = z.infer<typeof serviceCategory>;
