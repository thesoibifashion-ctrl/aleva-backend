export interface ExpectedStudioPaystackPayment {
  paymentId: string;
  bookingId: string;
  amountKobo: number;
  reference: string;
}

export interface StudioPaystackTransaction {
  status: string;
  amount: number;
  fees?: number;
  currency: string;
  reference: string;
  metadata?: { studioBookingId?: string; studioPaymentId?: string };
}

export function matchesStudioPaystackPayment(
  expected: ExpectedStudioPaystackPayment,
  transaction: StudioPaystackTransaction,
): boolean {
  return transaction.status === 'success'
    && transaction.amount === expected.amountKobo
    && transaction.currency === 'NGN'
    && transaction.reference === expected.reference
    && transaction.metadata?.studioBookingId === expected.bookingId
    && transaction.metadata?.studioPaymentId === expected.paymentId;
}
