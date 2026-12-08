export interface StudioService {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  tagline: string | null;
  startingPrice: number | null;
  durationMinutes: number | null;
  estimatedPhotoCount: number | null;
  includedPhotoCount: number;
  coverImageUrl: string | null;
  coverImagePublicId: string | null;
  metadata: Record<string, unknown>;
  moods: StudioServiceMood[];
  inspirations: StudioServiceInspiration[];
  pricingOptions?: import('./studio-pricing.types.js').StudioPricingOption[];
  pricingAddons?: import('./studio-pricing.types.js').StudioPricingAddon[];
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudioServiceMood {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  additionalPrice: number | null;
}

export interface StudioServiceInspiration {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string;
  imagePublicId: string;
  kind: 'photo_inspiration' | 'makeup_look';
  price: number | null;
  isActive: boolean;
  sortOrder: number;
}

export interface StudioMood {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  additionalPrice: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudioInspiration {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string;
  imagePublicId: string;
  kind: 'photo_inspiration' | 'makeup_look';
  price: number | null;
  isActive: boolean;
  sortOrder: number;
  services: Array<{ id: string; name: string; slug: string }>;
  moods: StudioMood[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateStudioServiceInput {
  name: string; slug: string; description?: string | null; tagline?: string | null;
  startingPrice?: number | null; durationMinutes?: number | null; estimatedPhotoCount?: number | null;
  includedPhotoCount?: number;
  coverImageUrl?: string | null; coverImagePublicId?: string | null;
  metadata?: Record<string, unknown>; isActive?: boolean; sortOrder?: number;
  moods?: StudioServiceMoodInput[];
}
export interface StudioServiceMoodInput extends StudioServiceMood {}
export type UpdateStudioServiceInput = Partial<CreateStudioServiceInput>;
export interface CreateStudioMoodInput { name: string; slug: string; description?: string | null; imageUrl?: string | null; additionalPrice?: number | null; isActive?: boolean }
export type UpdateStudioMoodInput = Partial<CreateStudioMoodInput>;
export interface CreateStudioInspirationInput {
  title: string;
  description?: string | null;
  imageUrl: string;
  imagePublicId: string;
  kind?: StudioInspiration['kind'];
  price?: number | null;
  isActive?: boolean;
  sortOrder?: number;
  serviceIds: string[];
  moodIds?: string[];
}
export type UpdateStudioInspirationInput = Partial<Omit<CreateStudioInspirationInput, 'serviceIds' | 'moodIds'>> & {
  serviceIds?: string[];
  moodIds?: string[];
};
