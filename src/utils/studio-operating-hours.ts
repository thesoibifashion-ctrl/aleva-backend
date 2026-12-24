import type { StudioDayName, StudioOperatingHours } from '../validators/studio-settings.validator.js';

export const DEFAULT_STUDIO_OPERATING_HOURS: StudioOperatingHours = {
  monday: { isOpen: true, openingTime: '09:00', closingTime: '19:00' },
  tuesday: { isOpen: true, openingTime: '09:00', closingTime: '19:00' },
  wednesday: { isOpen: true, openingTime: '09:00', closingTime: '19:00' },
  thursday: { isOpen: true, openingTime: '09:00', closingTime: '19:00' },
  friday: { isOpen: true, openingTime: '09:00', closingTime: '19:00' },
  saturday: { isOpen: true, openingTime: '09:00', closingTime: '19:00' },
  sunday: { isOpen: true, openingTime: '13:00', closingTime: '19:00' },
};

const dayNames: StudioDayName[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

export function getStudioDaySchedule(schedule: StudioOperatingHours, date: string) {
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return schedule[dayNames[weekday] ?? 'monday'];
}

export function isStudioBookingWithinHours(
  schedule: StudioOperatingHours,
  date: string,
  startTime: string,
  durationMinutes: number,
): boolean {
  const day = getStudioDaySchedule(schedule, date);
  const startMinute = timeToMinutes(startTime);
  return day.isOpen && startMinute % 60 === 0
    && startMinute >= timeToMinutes(day.openingTime)
    && startMinute < timeToMinutes(day.closingTime)
    && startMinute + durationMinutes <= timeToMinutes(day.closingTime);
}

export function getStudioHourlyWindows(schedule: StudioOperatingHours, date: string) {
  const day = getStudioDaySchedule(schedule, date);
  if (!day.isOpen) return [];
  const openingMinute = timeToMinutes(day.openingTime);
  const closingMinute = timeToMinutes(day.closingTime);
  const windows: Array<{ startTime: string; endTime: string; startMinute: number; endMinute: number }> = [];
  for (let startMinute = Math.ceil(openingMinute / 60) * 60; startMinute < closingMinute; startMinute += 60) {
    const endMinute = Math.min(startMinute + 60, closingMinute);
    const hour = Math.floor(startMinute / 60);
    windows.push({
      startTime: `${String(hour).padStart(2, '0')}:00`,
      endTime: `${String(Math.floor(endMinute / 60)).padStart(2, '0')}:${String(endMinute % 60).padStart(2, '0')}`,
      startMinute,
      endMinute,
    });
  }
  return windows;
}
