export interface StudioPricingInclusion {
  id: string; name: string; description: string | null; sortOrder: number;
}
export interface StudioPricingAddonImage {
  url: string;
  publicId: string;
}
export interface StudioPricingAddon {
  id: string; serviceId: string; pricingOptionId: string | null; packageId: string | null;
  name: string; description: string | null; price: number; isActive: boolean; sortOrder: number;
  images: StudioPricingAddonImage[];
}
export interface StudioPricingPackage {
  id: string; pricingOptionId: string; name: string; slug: string | null; description: string | null;
  outfitCount: number | null; price: number; includedSoftCopyCount: number;
  inclusions: StudioPricingInclusion[]; addons: StudioPricingAddon[];
  isActive: boolean; sortOrder: number; createdAt: string; updatedAt: string;
}
export interface StudioPricingOption {
  id: string; serviceId: string; name: string; slug: string | null; description: string | null;
  packages: StudioPricingPackage[]; addons: StudioPricingAddon[];
  isActive: boolean; sortOrder: number; createdAt: string; updatedAt: string;
}
export interface CreateStudioPricingOptionInput {
  name: string; slug?: string | null; description?: string | null; isActive?: boolean; sortOrder?: number;
}
export type UpdateStudioPricingOptionInput = Partial<CreateStudioPricingOptionInput>;
export interface StudioPricingInclusionInput { id?: string; name: string; description?: string | null; sortOrder?: number; }
export interface CreateStudioPricingPackageInput {
  name: string; slug?: string | null; description?: string | null; outfitCount?: number | null;
  price: number; includedSoftCopyCount?: number; inclusions?: StudioPricingInclusionInput[];
  isActive?: boolean; sortOrder?: number;
}
export type UpdateStudioPricingPackageInput = Partial<CreateStudioPricingPackageInput>;
export interface CreateStudioPricingAddonInput {
  name: string; description?: string | null; price: number; pricingOptionId?: string | null;
  packageId?: string | null; isActive?: boolean; sortOrder?: number; images?: StudioPricingAddonImage[];
}
export type UpdateStudioPricingAddonInput = Partial<CreateStudioPricingAddonInput>;
