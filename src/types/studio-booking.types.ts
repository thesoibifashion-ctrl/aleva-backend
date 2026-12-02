export type StudioBookingStatus = 'draft' | 'pending_review' | 'in_progress' | 'completed';
export type SubmittedStudioBookingStatus = Exclude<StudioBookingStatus, 'draft'>;

export interface StudioBookingInspiration {
  id: string;
  title: string;
  imageUrl: string;
  kind: 'photo_inspiration' | 'makeup_look';
  configuredPrice: number | null;
  makeupPriceSnapshot: number | null;
}

export interface StudioBookingItem {
  itemType: 'studio_service' | 'inspiration' | 'makeup';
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
}

export interface StudioBookingPayment {
  id: string;
  paymentType: 'studio';
  amount: number | null;
  paymentStatus: 'unpaid' | 'pending_approval' | 'paid' | 'rejected';
  receiptUrl: string | null;
  receiptPublicId: string | null;
  paymentRejectionReason: string | null;
  reviewedBy: { id: string; fullName: string | null } | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudioBooking {
  id: string;
  status: StudioBookingStatus;
  submittedAt: string | null;
  items: StudioBookingItem[];
  total: number | null;
  makeupSchedule: { startDate: string; startTime: string; endDate: string; endTime: string } | null;
  payment: StudioBookingPayment | null;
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
  createdAt: string;
  updatedAt: string;
}

export interface UpdateStudioBookingDraftInput {
  serviceId?: string | null;
  bookingDate?: string | null;
  bookedStartTime?: string | null;
  availabilityDateId?: string | null;
  availabilitySlotId?: string | null;
  inspirationIds?: string[];
  preferredLocation?: string | null;
  numberOfPeople?: number | null;
  specialRequests?: string | null;
  additionalNotes?: string | null;
  email?: string;
  phoneNumber?: string;
}

export interface CreateDirectStudioBookingInput {
  serviceId: string;
  inspirationIds: string[];
  makeupServiceIds: string[];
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
  makeupServiceIds?: string[];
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
  receiptUrl: string;
  receiptPublicId: string;
}

export type StudioBookingPaymentDecisionInput =
  | { paymentStatus: 'paid' }
  | { paymentStatus: 'rejected'; paymentRejectionReason: string };

export interface AdminStudioBookingFilters {
  status?: SubmittedStudioBookingStatus;
  serviceId?: string;
  date?: string;
  from?: string;
  to?: string;
  q?: string;
  paymentStatus?: StudioBookingPayment['paymentStatus'];
}
