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
      pool.query(`SELECT cs.booking_type, cs.status, COUNT(*)::int AS count FROM studio_booking_calendar_sync cs
        WHERE (cs.booking_type = 'studio' AND EXISTS (SELECT 1 FROM studio_bookings b WHERE b.id=cs.booking_id AND b.is_test=false))
          OR (cs.booking_type <> 'studio' AND EXISTS (SELECT 1 FROM service_bookings b WHERE b.id=cs.booking_id AND b.service_type=cs.booking_type AND b.is_test=false))
        GROUP BY cs.booking_type, cs.status ORDER BY cs.booking_type, cs.status`),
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
      pool.query(`SELECT o.id, o.booking_id, o.notification_type, o.recipient_email, o.status, o.retry_count,
          o.next_attempt_at, o.last_error, o.created_at
        FROM studio_notification_outbox o JOIN studio_bookings b ON b.id=o.booking_id AND b.is_test=false
        WHERE o.status = 'failed' ORDER BY o.updated_at DESC LIMIT 100`),
      pool.query(`SELECT cs.booking_type, cs.booking_id, cs.calendar_id, cs.event_id, cs.operation, cs.status, cs.retry_count,
          cs.next_attempt_at, cs.last_error, cs.updated_at
        FROM studio_booking_calendar_sync cs WHERE cs.status = 'failed'
          AND ((cs.booking_type = 'studio' AND EXISTS (SELECT 1 FROM studio_bookings b WHERE b.id=cs.booking_id AND b.is_test=false))
            OR (cs.booking_type <> 'studio' AND EXISTS (SELECT 1 FROM service_bookings b WHERE b.id=cs.booking_id AND b.service_type=cs.booking_type AND b.is_test=false)))
        ORDER BY cs.updated_at DESC LIMIT 100`),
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
    const rawType = req.params['type'];
    const bookingType = rawType === undefined ? 'studio' : String(rawType);
    if (!['studio', 'makeup', 'videography', 'rentals'].includes(bookingType)) throw AppError.badRequest('Invalid booking type');
    if (!await retryStudioCalendarSync(bookingId, bookingType as 'studio' | 'makeup' | 'videography' | 'rentals')) {
      throw AppError.notFound('Failed Calendar synchronization was not found');
    }
    void processStudioCalendarOutbox();
    sendSuccess(res, 'Calendar synchronization queued for retry', { bookingId, bookingType, status: 'pending' });
  } catch (error) { next(error); }
}
