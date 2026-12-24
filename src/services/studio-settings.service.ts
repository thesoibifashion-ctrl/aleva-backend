import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { DEFAULT_STUDIO_OPERATING_HOURS } from '../utils/studio-operating-hours.js';
import {
  studioHourlyCapacitySchema, studioOperatingHoursSchema,
  type StudioOperatingHours,
} from '../validators/studio-settings.validator.js';

export const STUDIO_OPERATING_HOURS_KEY = 'studio_operating_hours';
export const STUDIO_HOURLY_CAPACITY_KEY = 'studio_hourly_capacity';

export async function getStudioScheduleSettings(): Promise<{
  operatingHours: StudioOperatingHours;
  hourlyCapacity: number;
}> {
  const result = await pool.query(
    'SELECT key, value, value_json FROM settings WHERE key = ANY($1::text[])',
    [[STUDIO_OPERATING_HOURS_KEY, STUDIO_HOURLY_CAPACITY_KEY]],
  );
  const rows = new Map((result.rows as Array<{key:string;value:string|null;value_json:unknown|null}>)
    .map((row) => [row.key, row]));
  const scheduleRow = rows.get(STUDIO_OPERATING_HOURS_KEY);
  const scheduleResult = studioOperatingHoursSchema.safeParse(scheduleRow?.value_json ?? DEFAULT_STUDIO_OPERATING_HOURS);
  if (!scheduleResult.success) throw new AppError('Studio operating hours setting is invalid');
  const capacityRow = rows.get(STUDIO_HOURLY_CAPACITY_KEY);
  const capacityResult = studioHourlyCapacitySchema.safeParse(Number(capacityRow?.value ?? 4));
  if (!capacityResult.success) throw new AppError('Studio hourly capacity setting is invalid');
  return { operatingHours: scheduleResult.data, hourlyCapacity: capacityResult.data };
}
