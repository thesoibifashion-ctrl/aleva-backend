export type StudioPaymentAllocationComponent = 'shoot' | 'additional_photos';

export interface StudioBookingFinancialSummaryInput {
  shootCost: number;
  initialDepositRequired?: number | null;
  includedPhotoAllowance: number;
  additionalPhotoCount: number;
  additionalPhotoRate: number;
  additionalPhotoCharges?: number | null;
  totalPaidApproved: number;
  paidShoot: number;
  paidAdditionalPhotos: number;
}

export interface StudioBookingFinancialSummary {
  originalShootCost: number;
  initialDepositRequired: number;
  totalPaidApproved: number;
  remainingShootBalance: number;
  includedPhotoAllowance: number;
  additionalPhotoCount: number;
  additionalPhotoRate: number;
  additionalPhotoCharges: number;
  additionalPhotoBalance: number;
  totalBookingCost: number;
  totalOutstanding: number;
}

export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) throw new RangeError('Amount must be a finite number');
  return Math.round(amount * 100);
}

export function fromMinorUnits(amount: number): number {
  return amount / 100;
}

export function calculateStudioDeposit(shootCost: number, percentage = 20): number {
  if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) throw new RangeError('Deposit percentage must be between 0 and 100');
  return fromMinorUnits(Math.round(toMinorUnits(shootCost) * percentage / 100));
}

export function isValidInitialStudioPaymentAmount(
  method: 'bank_transfer' | 'paystack',
  amount: number,
  minimumAmount: number,
): boolean {
  const amountMinor = toMinorUnits(amount);
  const minimumMinor = toMinorUnits(minimumAmount);
  return method === 'paystack' ? amountMinor >= minimumMinor : amountMinor === minimumMinor;
}

export function isWithinOutstandingStudioBalance(amount: number, available: number): boolean {
  return toMinorUnits(amount) <= toMinorUnits(available);
}

export function calculateStudioBookingFinancialSummary(
  input: StudioBookingFinancialSummaryInput,
): StudioBookingFinancialSummary {
  const shootCost = Math.max(0, toMinorUnits(input.shootCost));
  const allowance = Math.max(0, Math.trunc(input.includedPhotoAllowance));
  const additionalPhotoCount = Math.max(0, Math.trunc(input.additionalPhotoCount));
  const rate = Math.max(0, toMinorUnits(input.additionalPhotoRate));
  const photoCharges = input.additionalPhotoCharges == null
    ? additionalPhotoCount * rate
    : Math.max(0, toMinorUnits(input.additionalPhotoCharges));
  const paid = Math.max(0, toMinorUnits(input.totalPaidApproved));
  const paidShoot = Math.max(0, toMinorUnits(input.paidShoot));
  const paidPhotos = Math.max(0, toMinorUnits(input.paidAdditionalPhotos));
  const totalCost = shootCost + photoCharges;

  return {
    originalShootCost: fromMinorUnits(shootCost),
    initialDepositRequired: input.initialDepositRequired == null
      ? calculateStudioDeposit(fromMinorUnits(shootCost))
      : fromMinorUnits(Math.max(0, toMinorUnits(input.initialDepositRequired))),
    totalPaidApproved: fromMinorUnits(paid),
    remainingShootBalance: fromMinorUnits(Math.max(0, shootCost - paidShoot)),
    includedPhotoAllowance: allowance,
    additionalPhotoCount,
    additionalPhotoRate: fromMinorUnits(rate),
    additionalPhotoCharges: fromMinorUnits(photoCharges),
    additionalPhotoBalance: fromMinorUnits(Math.max(0, photoCharges - paidPhotos)),
    totalBookingCost: fromMinorUnits(totalCost),
    totalOutstanding: fromMinorUnits(Math.max(0, totalCost - paid)),
  };
}

export function allocateStudioPayment(
  amount: number,
  shootDue: number,
  photosDue: number,
): Array<{ component: StudioPaymentAllocationComponent; amount: number }> {
  let remaining = toMinorUnits(amount);
  const shootAmount = Math.min(remaining, Math.max(0, toMinorUnits(shootDue)));
  remaining -= shootAmount;
  const photosAmount = Math.min(remaining, Math.max(0, toMinorUnits(photosDue)));
  remaining -= photosAmount;
  const allocations: Array<{ component: StudioPaymentAllocationComponent; amount: number }> = [];
  if (shootAmount > 0) allocations.push({ component: 'shoot', amount: fromMinorUnits(shootAmount) });
  if (photosAmount > 0) allocations.push({ component: 'additional_photos', amount: fromMinorUnits(photosAmount) });
  if (remaining > 0) throw new RangeError('Payment exceeds the outstanding booking amount');
  return allocations;
}
