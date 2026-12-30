import type { Request, Response, NextFunction } from 'express';
import { getAllSettings, patchSetting } from '../services/settings.service.js';
import { findSettingByKey } from '../repositories/settings.repository.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import { z } from 'zod';
import { studioHourlyCapacitySchema, studioOperatingHoursSchema, photographyDepositPercentageSchema } from '../validators/studio-settings.validator.js';
import { getStudioScheduleSettings, STUDIO_HOURLY_CAPACITY_KEY, STUDIO_OPERATING_HOURS_KEY } from '../services/studio-settings.service.js';
import { formatBookkeepingDate, toPostgresDate } from '../utils/bookkeeping-date.js';

const patchSettingSchema = z.object({
  value: z.union([z.string(), z.boolean()]).nullable().optional(),
  valueJson: z.unknown().optional(),
}).refine(
  (d) => d.value !== undefined || d.valueJson !== undefined,
  'value or valueJson must be provided',
);

const booleanSettingKeys = new Set([
  'notify_customer_on_quote', 'notify_admin_on_quote', 'notify_customer_on_cart', 'notify_admin_on_cart',
  'notify_customer_on_contact', 'notify_admin_on_contact', 'notify_customer_on_academy', 'notify_admin_on_academy',
  'notify_customer_on_order_status',
]);
const emailSettingKeys = new Set(['notification_email']);

export function validateSettingValue(key: string, value: string | boolean | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (key === 'additionalPhotoRate') {
    const amount = typeof value === 'string' ? value.trim() : '';
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(amount) || !Number.isFinite(Number(amount))) {
      throw AppError.badRequest('additionalPhotoRate must be a non-negative monetary amount with at most two decimal places');
    }
    return amount;
  }
  if (key === 'photography_deposit_percentage') {
    if (typeof value !== 'string') throw AppError.badRequest('photography_deposit_percentage must be a number between 0 and 100');
    const parsed = photographyDepositPercentageSchema.safeParse(value);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid photography deposit percentage');
    return String(parsed.data);
  }
  if (key === 'bookkeeping_refund_percentage') {
    const parsed = typeof value === 'string' && /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) throw AppError.badRequest('bookkeeping_refund_percentage must be a number from 0 to 100');
    return String(parsed);
  }
  if (key === 'bookkeeping_start_date') {
    const normalized = typeof value === 'string' ? toPostgresDate(value) : null;
    if (!normalized) throw AppError.badRequest('bookkeeping_start_date must be a valid YYYY-MM-DD date');
    return normalized;
  }
  if (booleanSettingKeys.has(key)) {
    if (typeof value === 'boolean') return String(value);
    if (value === 'true' || value === 'false') return value;
    throw AppError.badRequest(`${key} must be a boolean`);
  }
  if (emailSettingKeys.has(key) && value !== null && !z.string().email().safeParse(value).success) {
    throw AppError.badRequest(`${key} must be a valid email address`);
  }
  if (key.endsWith('_url') && value !== null && !z.string().url().safeParse(value).success) {
    throw AppError.badRequest(`${key} must be a valid URL`);
  }
  if (typeof value === 'string' && value.length > 10_000) throw AppError.badRequest('value must not exceed 10000 characters');
  return value === null ? null : String(value);
}

export async function listSettings(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const settings = (await getAllSettings()).map((setting) => setting.key === 'bookkeeping_start_date' && setting.value
      ? { ...setting, value: formatBookkeepingDate(setting.value) }
      : setting);
    sendSuccess(res, 'Settings retrieved', settings);
  } catch (err) {
    next(err);
  }
}

export async function getPhotographyDepositPercentage(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const setting = await findSettingByKey('photography_deposit_percentage');
    if (!setting) throw AppError.notFound('Photography deposit percentage setting is not initialized');
    const value = Number(setting.value);
    if (!Number.isFinite(value) || value <= 0 || value > 100) throw new AppError('Photography deposit percentage setting is invalid');
    sendSuccess(res, 'Photography deposit percentage retrieved', { key: setting.key, value });
  } catch (err) { next(err); }
}

export async function getAdditionalPhotoRate(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const setting = await findSettingByKey('additionalPhotoRate');
    if (!setting || setting.value === null || setting.value.trim() === '') {
      throw AppError.notFound('Additional photo rate setting is not initialized');
    }
    const value = Number(setting.value);
    if (!Number.isFinite(value) || value < 0) throw new AppError('Additional photo rate setting is invalid');
    sendSuccess(res, 'Additional photo rate retrieved', { key: setting.key, value });
  } catch (err) { next(err); }
}

export async function getStudioOperatingHours(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { operatingHours } = await getStudioScheduleSettings();
    sendSuccess(res, 'Studio operating hours retrieved', { key: STUDIO_OPERATING_HOURS_KEY, valueJson: operatingHours });
  } catch (err) { next(err); }
}

export async function updateStudioOperatingHours(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = z.object({ valueJson: studioOperatingHoursSchema }).strict().safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid Studio operating hours');
    const setting = await patchSetting(STUDIO_OPERATING_HOURS_KEY, undefined, parsed.data.valueJson);
    sendSuccess(res, 'Studio operating hours updated', setting);
  } catch (err) { next(err); }
}

export async function getStudioHourlyCapacity(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { hourlyCapacity } = await getStudioScheduleSettings();
    sendSuccess(res, 'Studio hourly capacity retrieved', { key: STUDIO_HOURLY_CAPACITY_KEY, value: hourlyCapacity });
  } catch (err) { next(err); }
}

export async function updateStudioHourlyCapacity(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = z.object({ value: studioHourlyCapacitySchema }).strict().safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid Studio hourly capacity');
    const setting = await patchSetting(STUDIO_HOURLY_CAPACITY_KEY, String(parsed.data.value));
    sendSuccess(res, 'Studio hourly capacity updated', setting);
  } catch (err) { next(err); }
}

export async function updateSetting(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = patchSettingSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid request body');
    }
    const setting = await patchSetting(req.params['key'] as string, validateSettingValue(req.params['key'] as string, parsed.data.value), parsed.data.valueJson);
    sendSuccess(res, 'Setting updated', setting.key === 'bookkeeping_start_date' && setting.value
      ? { ...setting, value: formatBookkeepingDate(setting.value) }
      : setting);
  } catch (err) {
    next(err);
  }
}
