export interface StudioAvailabilityBlock {
  id: string;
  date: string;
  notes: string | null;
  isBlocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudioHourlyAvailability {
  date: string;
  startTime: string;
  endTime: string;
  capacity: number;
  bookedCount: number;
  remainingCapacity: number;
  isAvailable: boolean;
}

export interface AvailabilityDateFilter { from: string; to: string }
export interface CreateAvailabilityBlockInput { date: string; notes?: string | null }
export interface UpdateAvailabilityBlockInput { isBlocked?: boolean; notes?: string | null }
