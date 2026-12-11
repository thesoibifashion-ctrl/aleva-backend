import type { Request, Response, NextFunction } from 'express';
import { getAllSettings, patchSetting } from '../services/settings.service.js';
import { findSettingByKey } from '../repositories/settings.repository.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import { z } from 'zod';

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
    const settings = await getAllSettings();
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
    sendSuccess(res, 'Setting updated', setting);
  } catch (err) {
    next(err);
  }
}
