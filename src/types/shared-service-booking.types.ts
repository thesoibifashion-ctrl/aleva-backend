import type { ApiSuccess } from './api.types.js';
import type { SharedServiceType } from './shared-service.types.js';

export type SharedServiceBookingStatus = 'pending_review' | 'in_progress' | 'completed' | 'cancelled';
export type SharedServicePaymentStatus = 'initializing' | 'pending' | 'pending_approval' | 'paid' | 'rejected' | 'failed';
export interface SharedServiceBookingItem {
  itemType: 'service' | 'addon'; id: string; name: string; description: string | null;
  quantity: number; unitPrice: number; subtotal: number;
}
export interface SharedServicePayment {
  id: string; method: 'bank_transfer' | 'paystack'; reference: string; amount: number;
  actualAmount: number | null; paymentStatus: SharedServicePaymentStatus;
  receiptUrl: string | null; receiptPublicId: string | null; authorizationUrl: string | null;
  accessCode: string | null; paymentRejectionReason: string | null; submittedAt: string | null;
  approvedAt: string | null; reviewedBy: string | null; reviewedAt: string | null;
  createdAt: string; updatedAt: string;
}
export interface SharedServiceFinancialSummary {
  totalBookingCost: number; initialDepositRequired: number;
  totalPaidApproved: number; totalOutstanding: number;
}
export interface SharedServiceBooking {
  id: string; bookingReference: string; type: SharedServiceType; serviceId: string;
  service: { name: string; slug: string; images: string[] };
  status: SharedServiceBookingStatus; bookingDate: string; startTime: string; endTime: string;
  numberOfPeople: number | null; durationHours: number | null; rentalQuantity: number | null;
  items: SharedServiceBookingItem[]; total: number; notes: string | null;
  payments: SharedServicePayment[]; financialSummary: SharedServiceFinancialSummary;
  createdAt: string; updatedAt: string;
}
export type SharedServiceBookingResponse = ApiSuccess<SharedServiceBooking>;
export type SharedServiceBookingListResponse = ApiSuccess<SharedServiceBooking[]>;
type SharedBookingScheduleInput =
  | { bookingDate: string; startTime: string; availabilitySlotId?: string }
  | { availabilitySlotId: string; bookingDate?: string; startTime?: string };
export type CreateMakeupBookingInput = SharedBookingScheduleInput & {
  serviceId: string; numberOfPeople: number; addonIds?: string[]; notes?: string | null;
};
export type CreateVideographyBookingInput = SharedBookingScheduleInput & {
  serviceId: string; durationHours: number; addonIds?: string[]; notes?: string | null;
};
export interface CreateRentalBookingInput {
  serviceId: string; availabilitySlotId?: string; bookingDate: string; startTime: string; endTime: string;
  rentalQuantity: number; addonIds?: string[]; notes?: string | null;
}
export type CreateSharedServiceBookingInput = CreateMakeupBookingInput | CreateVideographyBookingInput | CreateRentalBookingInput;
export interface CreateSharedServiceBookingResult {
  booking: SharedServiceBooking;
  paystackPayment?: SharedServicePaystackInitialization;
}
export type SharedServiceBookingCreationResponse = ApiSuccess<CreateSharedServiceBookingResult>;
export interface SharedServicePaystackInitialization {
  paymentId: string; amount: number; reference: string; accessCode: string; authorizationUrl: string;
}
export interface InitializeSharedServicePaystackInput { amount?: number }
export type SharedServicePaystackInitializationResponse = ApiSuccess<SharedServicePaystackInitialization>;
export interface SharedServicePaystackVerification {
  paymentId: string; bookingId: string; paymentStatus: 'paid' | 'pending' | 'failed'; amount: number; currency: 'NGN';
}
export type SharedServicePaystackVerificationResponse = ApiSuccess<SharedServicePaystackVerification>;
export type SubmitSharedServiceTransferResponse = SharedServiceBookingResponse;
export interface SubmitSharedServiceTransferInput { amount?: number; receiptUrl: string; receiptPublicId: string }
export type SharedServicePaymentDecisionInput =
  | { paymentStatus: 'paid'; actualAmount: number }
  | { paymentStatus: 'rejected'; paymentRejectionReason: string };
