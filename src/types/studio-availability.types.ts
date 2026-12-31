export interface StudioAvailabilityBlock {
  id: string;
  date: string;
  notes: string | null;
  isBlocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudioUnavailableHour {
  date: string;
  startTime: string;
  endTime: string;
}

export interface AvailabilityDateFilter { from: string; to: string }
export interface CreateAvailabilityBlockInput { date: string; notes?: string | null }
export interface UpdateAvailabilityBlockInput { isBlocked?: boolean; notes?: string | null }
