export type StudioPhotoAssignmentStatus = 'assigned' | 'in_progress' | 'completed';
export interface EligiblePhotographyStaff { id: string; fullName: string; email: string }
export interface SelectedPhotographyPhoto {
  id: string; imageUrl: string; imagePublicId: string; originalFileName: string | null;
  caption: string | null; sortOrder: number; createdAt: string; updatedAt: string;
}
export interface PhotographyAllocationRequest { assignments: Array<{ photoId: string; staffId: string }> }
export interface PhotographyAssignmentStatusRequest {
  status: 'in_progress' | 'completed';
  editedPhoto?: { imageUrl: string; imagePublicId: string };
}
export interface StudioPhotoAssignment {
  id: string; bookingId: string; galleryId: string; photoId: string; originalFileName: string | null;
  imageUrl: string; imagePublicId: string; staff: { id: string; fullName: string; email: string };
  assignedBy: { id: string; fullName: string }; status: StudioPhotoAssignmentStatus;
  assignedAt: string; completedAt: string | null;
  editedPhoto: { imageUrl: string; imagePublicId: string } | null;
  history?: StudioPhotoAssignmentHistory[];
}
export interface StudioPhotoAssignmentHistory {
  id: string; action: 'assigned' | 'reassigned' | 'status_changed' | 'completed';
  previousStaffId: string | null; staffId: string; actorId: string;
  previousStatus: string | null; status: string; editedImageUrl: string | null;
  editedImagePublicId: string | null; createdAt: string;
}
export interface AssignmentOverview {
  bookingId: string; counts: { selected: number; assigned: number; unassigned: number; completed: number; inProgress: number; pending: number };
  staff: Array<{ staff: { id: string; fullName: string; email: string }; counts: { assigned: number; completed: number; inProgress: number; pending: number }; assignments: StudioPhotoAssignment[] }>;
  assignments: StudioPhotoAssignment[];
}
