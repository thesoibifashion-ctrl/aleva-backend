export interface MakeupService {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  startingPrice: number | null;
  durationMinutes: number | null;
  images: string[];
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMakeupInput {
  name: string;
  description?: string | null;
  startingPrice?: number | null;
  durationMinutes?: number | null;
  images?: string[];
  isActive?: boolean;
  sortOrder?: number;
}

export type UpdateMakeupInput = Partial<CreateMakeupInput>;
