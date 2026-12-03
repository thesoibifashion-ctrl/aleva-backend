import { randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import {
  completeStudioCalendarAuthorization, consumeStudioCalendarOAuthState, getStudioCalendarAuthorizationStatus,
  persistStudioCalendarOAuthState, retryStudioCalendarSync, studioCalendarAuthorizationUrl,
} from '../services/studio-calendar.service.js';
import { retryStudioNotification, processStudioEmailOutbox } from '../services/studio-notifications.service.js';
import { processStudioCalendarOutbox } from '../services/studio-calendar.service.js';

const callbackPath = '/api/admin/studio/calendar/oauth/callback';

export async function beginStudioCalendarAuthorization(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const state = randomBytes(32).toString('base64url');
    const url = studioCalendarAuthorizationUrl(state);
    await persistStudioCalendarOAuthState(state);
    sendSuccess(res, 'Google Calendar authorization URL created', { authorizationUrl: url });
  } catch (error) { next(error); }
}

export async function completeStudioCalendarAuthorizationCallback(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const supplied = typeof req.query['state'] === 'string' ? req.query['state'] : '';
    if (!supplied || !await consumeStudioCalendarOAuthState(supplied)) throw AppError.forbidden('Google Calendar OAuth state is invalid, expired, or already used');
    if (typeof req.query['error'] === 'string') throw AppError.badRequest('Google Calendar authorization was not granted');
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : '';
    if (!code) throw AppError.badRequest('Google Calendar authorization code is missing');
    await completeStudioCalendarAuthorization(code);
    sendSuccess(res, 'Dedicated Aleva Google Calendar account authorized', { authorized: true, accountEmail: 'alevastudiosbykamdi@gmail.com' });
  } catch (error) { next(error); }
}

export async function getStudioCalendarStatus(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const [authorization, sync] = await Promise.all([
      getStudioCalendarAuthorizationStatus(),
      pool.query(`SELECT status, COUNT(*)::int AS count FROM studio_booking_calendar_sync
        GROUP BY status ORDER BY status`),
    ]);
    sendSuccess(res, 'Studio Calendar status retrieved', {
      ...authorization,
      synchronization: sync.rows,
    });
  } catch (error) { next(error); }
}

export async function listFailedStudioDeliveries(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const [notifications, calendar] = await Promise.all([
      pool.query(`SELECT id, booking_id, notification_type, recipient_email, status, retry_count,
          next_attempt_at, last_error, created_at
        FROM studio_notification_outbox WHERE status = 'failed' ORDER BY updated_at DESC LIMIT 100`),
      pool.query(`SELECT booking_id, calendar_id, event_id, operation, status, retry_count,
          next_attempt_at, last_error, updated_at
        FROM studio_booking_calendar_sync WHERE status = 'failed' ORDER BY updated_at DESC LIMIT 100`),
    ]);
    sendSuccess(res, 'Failed Studio notification and Calendar jobs retrieved', {
      notifications: notifications.rows,
      calendar: calendar.rows,
    });
  } catch (error) { next(error); }
}

export async function retryStudioNotificationDelivery(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'] as string;
    if (!await retryStudioNotification(id)) throw AppError.notFound('Failed Studio notification not found');
    void processStudioEmailOutbox();
    sendSuccess(res, 'Studio notification queued for retry', { id, status: 'pending' });
  } catch (error) { next(error); }
}

export async function retryStudioCalendarDelivery(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const bookingId = req.params['id'] as string;
    if (!await retryStudioCalendarSync(bookingId)) throw AppError.notFound('Failed Studio Calendar synchronization was not found');
    void processStudioCalendarOutbox();
    sendSuccess(res, 'Studio Calendar synchronization queued for retry', { bookingId, status: 'pending' });
  } catch (error) { next(error); }
}
