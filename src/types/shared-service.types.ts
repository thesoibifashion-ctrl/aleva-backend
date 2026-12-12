export type SharedServiceType = 'makeup' | 'videography' | 'rentals';
export type SharedServicePricingUnit = 'person' | 'hour' | 'rental_hour';

export interface SharedServiceAddon {
  id: string; serviceId: string; serviceType: SharedServiceType; name: string;
  description: string | null; price: number; isActive: boolean; sortOrder: number;
  createdAt: string; updatedAt: string;
}
export interface SharedService {
  id: string; type: SharedServiceType; name: string; slug: string; description: string | null;
  images: string[]; durationMinutes: number | null; startingPrice: number | null;
  availableQuantity: number | null; pricingUnit: SharedServicePricingUnit; isActive: boolean; sortOrder: number;
  addons: SharedServiceAddon[]; createdAt: string; updatedAt: string;
}
export interface SharedServiceInput {
  name: string; description?: string | null; startingPrice?: number | null;
  durationMinutes?: number | null; images?: string[]; isActive?: boolean; sortOrder?: number;
  availableQuantity?: number | null;
}
export type UpdateSharedServiceInput = Partial<SharedServiceInput>;
export interface SharedServiceAddonInput {
  name: string; description?: string | null; price: number; isActive?: boolean; sortOrder?: number;
}
export type UpdateSharedServiceAddonInput = Partial<SharedServiceAddonInput>;

export interface SharedServiceAvailabilitySlot {
  id: string; startTime: string; endTime: string; capacity: number; bookedCount: number;
  remainingCapacity: number; remainingQuantity: number | null; isOpen: boolean; isAvailable: boolean;
}
export interface SharedServiceAvailabilityDate {
  id: string; serviceId: string; serviceType: SharedServiceType; date: string;
  isOpen: boolean; notes: string | null; slots: SharedServiceAvailabilitySlot[];
}
export interface SharedServiceAvailabilityFilter { from: string; to: string; status?: 'open' | 'closed' | 'all' }
export interface SharedServiceAvailabilityDateInput { date: string; isOpen?: boolean; notes?: string | null }
export interface SharedServiceAvailabilitySlotInput {
  startTime: string; endTime: string; capacity?: number; isOpen?: boolean;
}
