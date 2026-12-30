import type { SharedServiceType } from '../types/shared-service.types.js';
import { studioCalendarDateTime } from './studioCalendarTime.js';

export type BookingCalendarType = 'studio' | SharedServiceType;

export interface BookingCalendarEventInput {
  id: string;
  bookingType: BookingCalendarType;
  bookingReference: string;
  customerName: string;
  customerEmail: string | null;
  serviceName: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  location?: string | null;
  notes?: string | null;
  specialRequests?: string | null;
  items?: unknown;
  numberOfPeople?: number | null;
  durationHours?: number | null;
  rentalQuantity?: number | null;
  paymentStatus: string;
  paymentSummary: string;
}

const typeLabels: Record<BookingCalendarType, string> = {
  studio: 'Photography / Studio',
  makeup: 'Makeup',
  videography: 'Videography',
  rentals: 'Rentals',
};

function itemNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const name = (item as Record<string, unknown>)['name'];
    return typeof name === 'string' && name.trim() ? [name.trim()] : [];
  });
}

function validEmail(value: string | null): string | undefined {
  const email = value?.trim();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
}

export function bookingCalendarAttendees(emails: Array<string | null>): Array<{ email: string }> {
  const unique = new Map<string, string>();
  for (const value of emails) {
    const email = validEmail(value);
    if (email && !unique.has(email.toLowerCase())) unique.set(email.toLowerCase(), email);
  }
  return [...unique.values()].map((email) => ({ email }));
}

export function buildBookingCalendarEvent(input: BookingCalendarEventInput, timeZone: string): Record<string, unknown> {
  const label = typeLabels[input.bookingType];
  const selectedItems = itemNames(input.items);
  const details = [
    `Booking reference: ${input.bookingReference}`,
    `Customer: ${input.customerName}`,
    `Customer email: ${input.customerEmail?.trim() || 'Unavailable'}`,
    `Booking type: ${label}`,
    `Service: ${input.serviceName}`,
    `Booking date: ${input.bookingDate}`,
    `Time: ${input.startTime}–${input.endTime}`,
    selectedItems.length ? `Package / selected details: ${selectedItems.join(', ')}` : '',
    input.numberOfPeople != null ? `Number of people: ${input.numberOfPeople}` : '',
    input.durationHours != null ? `Duration: ${input.durationHours} hours` : '',
    input.rentalQuantity != null ? `Rental quantity: ${input.rentalQuantity}` : '',
    input.location?.trim() ? `Location: ${input.location.trim()}` : '',
    input.notes?.trim() ? `Booking notes: ${input.notes.trim()}` : '',
    input.specialRequests?.trim() ? `Special requests: ${input.specialRequests.trim()}` : '',
    `Payment status: ${input.paymentStatus} (${input.paymentSummary})`,
  ].filter(Boolean);
  return {
    id: `aleva${input.bookingType === 'studio' ? '' : input.bookingType[0]}${input.id.replaceAll('-', '').toLowerCase()}`,
    summary: `Aleva ${label} — ${input.customerName} — ${input.bookingReference}`,
    description: details.join('\n'),
    ...(input.location?.trim() ? { location: input.location.trim() } : {}),
    start: { dateTime: studioCalendarDateTime(input.bookingDate, input.startTime, timeZone), timeZone },
    end: { dateTime: studioCalendarDateTime(input.bookingDate, input.endTime, timeZone), timeZone },
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 1440 }, { method: 'popup', minutes: 120 }] },
  };
}
