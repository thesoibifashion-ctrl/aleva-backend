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

export interface StudioBooking {
  id: string;
  status: StudioBookingStatus;
  submittedAt: string | null;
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
}

export interface AdminStudioBookingFilters {
  status?: SubmittedStudioBookingStatus;
  serviceId?: string;
  date?: string;
  from?: string;
  to?: string;
  q?: string;
}
