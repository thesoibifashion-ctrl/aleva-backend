import type { ApiSuccess } from './api.types.js';

export type StudioBookingStatus = 'draft' | 'pending_review' | 'in_progress' | 'completed';
export type SubmittedStudioBookingStatus = Exclude<StudioBookingStatus, 'draft'>;

export interface PhotographyDepositPercentageSetting {
  key: 'photography_deposit_percentage';
  value: number;
}

export type PhotographyDepositPercentageResponse = ApiSuccess<PhotographyDepositPercentageSetting>;

export interface StudioBookingInspiration {
  id: string;
  title: string;
  imageUrl: string;
  kind: 'photo_inspiration' | 'makeup_look';
  configuredPrice: number | null;
  makeupPriceSnapshot: number | null;
}

export interface StudioBookingMood {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  additionalPrice: number | null;
}

export interface StudioBookingItem {
  itemType: 'studio_service' | 'pricing_package' | 'pricing_addon' | 'inspiration' | 'mood' | 'makeup' | 'additional_photos';
  originalId: string;
  slug: string | null;
  name: string;
  description: string | null;
  tagline: string | null;
  imageUrl: string | null;
  imagePublicId: string | null;
  images: string[];
  kind: 'photo_inspiration' | 'makeup_look' | null;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  durationMinutes: number | null;
  estimatedPhotoCount: number | null;
  pricingOptionId?: string | null;
  pricingOptionName?: string | null;
  pricingPackageId?: string | null;
  outfitCount?: number | null;
  includedSoftCopyCount?: number | null;
  inclusions?: Array<{ name: string; description: string | null; sortOrder: number }>;
}

export interface StudioBookingPayment {
  id: string;
  paymentType: 'studio';
  method: 'bank_transfer' | 'paystack' | 'rewards';
  reference: string;
  /** Expected amount requested/initiated for this payment. */
  amount: number;
  /** Actual received amount; null until approved. Paystack values reflect verified amount. */
  actualAmount: number | null;
  paymentStatus: 'unpaid' | 'initializing' | 'pending' | 'pending_approval' | 'paid' | 'rejected' | 'failed';
  receiptUrl: string | null;
  receiptPublicId: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  accessCode: string | null;
  authorizationUrl: string | null;
  paymentRejectionReason: string | null;
  reviewedBy: { id: string; fullName: string | null } | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudioBooking {
  id: string;
  isTest: boolean;
  bookingReference: string;
  status: StudioBookingStatus;
  submittedAt: string | null;
  items: StudioBookingItem[];
  total: number | null;
  makeupSchedule: { startDate: string; startTime: string; endDate: string; endTime: string } | null;
  payment: StudioBookingPayment | null;
  payments: StudioBookingPayment[];
  financialSummary: StudioBookingFinancialSummary | null;
  email: string | null;
  phoneNumber: string | null;
  customer: { id: string; fullName: string; email: string; phone: string | null };
  service: { id: string; name: string; slug: string; description: string | null; tagline: string | null; startingPrice: number | null; durationMinutes: number | null; estimatedPhotoCount: number | null; coverImageUrl: string | null } | null;
  schedule: { dateId: string | null; date: string | null; slotId: string | null; startTime: string | null; endTime: string | null } | null;
  preferredLocation: string | null;
  numberOfPeople: number | null;
  specialRequests: string | null;
  additionalNotes: string | null;
  inspirations: StudioBookingInspiration[];
  moods: StudioBookingMood[];
  pricingOptionId: string | null;
  pricingPackageId: string | null;
  pricingAddonIds: string[];
  createdAt: string;
  updatedAt: string;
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

/** Customer booking API payload; `total` is the photography booking price. */
export type CustomerStudioBookingResponse = ApiSuccess<StudioBooking>;
export type CustomerStudioBookingListResponse = ApiSuccess<StudioBooking[]>;

export interface UpdateStudioBookingDraftInput {
  isTest?: boolean;
  serviceId?: string | null;
  bookingDate?: string | null;
  bookedStartTime?: string | null;
  availabilityDateId?: string | null;
  availabilitySlotId?: string | null;
  inspirationIds?: string[];
  moodIds?: string[];
  pricingOptionId?: string | null;
  pricingPackageId?: string | null;
  pricingAddonIds?: string[];
  preferredLocation?: string | null;
  numberOfPeople?: number | null;
  specialRequests?: string | null;
  additionalNotes?: string | null;
  email?: string;
  phoneNumber?: string;
}

export interface CreateDirectStudioBookingInput {
  isTest?: boolean;
  paymentMethod?: 'bank_transfer' | 'paystack';
  paymentAmount?: number;
  serviceId: string;
  inspirationIds: string[];
  moodIds: string[];
  makeupServiceIds: string[];
  pricingOptionId?: string;
  pricingPackageId?: string;
  pricingAddonIds?: string[];
  bookingDate: string;
  bookedStartTime: string;
  preferredLocation: string;
  numberOfPeople: number;
  email?: string;
  phoneNumber?: string;
  specialRequests?: string | null;
  additionalNotes?: string | null;
}

export interface UpdateSubmittedStudioBookingInput {
  serviceId?: string;
  inspirationIds?: string[];
  moodIds?: string[];
  makeupServiceIds?: string[];
  pricingOptionId?: string | null;
  pricingPackageId?: string | null;
  pricingAddonIds?: string[];
  bookingDate?: string;
  bookedStartTime?: string;
  preferredLocation?: string;
  numberOfPeople?: number;
  notes?: string | null;
  specialRequests?: string | null;
  additionalNotes?: string | null;
  email?: string;
  phoneNumber?: string;
}

export interface SubmitStudioBookingPaymentProofInput {
  amount?: number;
  receiptUrl: string;
  receiptPublicId: string;
}

export interface CreateStudioBookingPaymentInput {
  amount?: number;
}

export type StudioBookingPaymentDecisionInput =
  /** Admin approval request for a bank transfer; actualAmount is required. */
  | { paymentStatus: 'paid'; paymentId?: string; actualAmount: number }
  /** Admin rejection retains the existing required reason. */
  | { paymentStatus: 'rejected'; paymentId?: string; paymentRejectionReason: string };

export interface AdminStudioBookingFilters {
  includeTest?: boolean;
  status?: SubmittedStudioBookingStatus;
  serviceId?: string;
  date?: string;
  from?: string;
  to?: string;
  q?: string;
  paymentStatus?: StudioBookingPayment['paymentStatus'];
}
