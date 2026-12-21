import type { StudioBookingFinancialSummary } from '../utils/studio-booking-finance.js';

export type StudioGalleryStatus = 'draft' | 'available' | 'archived';

export interface StudioGalleryPhoto {
  id: string;
  imageUrl: string;
  imagePublicId: string;
  originalFileName: string | null;
  caption: string | null;
  sortOrder: number;
  isSelected: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface StudioGalleryEdit {
  id: string;
  originalPhotoId: string | null;
  imageUrl: string;
  imagePublicId: string;
  caption: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface StudioBookingGallerySummary {
  id: string;
  bookingId: string;
  status: StudioGalleryStatus;
  selectionSubmittedAt: string | null;
  title: string | null;
  customer: { id: string; fullName: string; email: string };
  service: { id: string; name: string } | null;
  bookingDate: string;
  createdAt: string;
  updatedAt: string;
  originalPhotoCount: number;
  editedPhotoCount: number;
  isEdited: boolean;
  /** Returned for customer galleries; admin gallery responses omit it. */
  financialSummary?: StudioBookingFinancialSummary | null;
  originalPreview: { imageUrl: string } | null;
  editedPreview: { imageUrl: string } | null;
}
export interface StudioBookingGallery extends StudioBookingGallerySummary {
  customer: { id: string; fullName: string; email: string; phone: string | null };
  service: { id: string; name: string; slug: string } | null;
  bookingTime: { startTime: string; endTime: string };
  includedPhotoAllowance: number;
  additionalPhotoRate: number;
  /** Customer-only draft state, kept separate from the submitted selection. */
  draftSelection?: CustomerStudioGalleryDraftSelection | null;
  originalPhotos: StudioGalleryPhoto[];
  editedPhotos?: StudioGalleryEdit[];
}
export interface CreateStudioBookingGalleryInput { bookingId: string; title?: string | null }
export interface UpdateStudioBookingGalleryInput { title?: string | null; status?: StudioGalleryStatus }
export interface CreateStudioGalleryPhotoInput {
  imageUrl: string;
  imagePublicId: string;
  originalFileName?: string | null;
  caption?: string | null;
  sortOrder?: number;
}
export interface CreateStudioGalleryEditInput {
  imageUrl: string;
  imagePublicId: string;
  originalPhotoId?: string | null;
  caption?: string | null;
}
export interface UpdateStudioGalleryEditInput {
  imageUrl?: string;
  imagePublicId?: string;
  originalPhotoId?: string | null;
  caption?: string | null;
}
export interface StudioGalleryFilters { status?: StudioGalleryStatus; bookingId?: string; q?: string; includeTest?: boolean }
export interface CustomerStudioGallerySelectionInput { photoIds: string[] }
export interface CustomerStudioGalleryDraftSelection {
  galleryId: string;
  photoIds: string[];
  updatedAt: string | null;
}
