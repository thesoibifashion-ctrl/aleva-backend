import { BRAND, emailShell, metaRow } from './emailBrand.js';
import type { StudioNotificationType } from '../repositories/studio-integrations.repository.js';

export type StudioNotificationPayload = Record<string, unknown> & { audience?: 'customer' | 'admin' };

function escape(value: unknown): string {
  return String(value ?? '—').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

const subjectLabels: Record<StudioNotificationType, { customer: string; admin: string }> = {
  booking_submitted: { customer: 'We received your Studio booking', admin: 'New Studio booking submitted' },
  booking_cancelled: { customer: 'Your Studio booking was cancelled', admin: 'Studio booking cancelled' },
  payment_receipt_submitted: { customer: 'Studio payment receipt submitted', admin: 'Studio payment receipt needs review' },
  payment_approved: { customer: 'Your Studio payment was approved', admin: 'Studio payment approved' },
  payment_rejected: { customer: 'Action needed for your Studio payment', admin: 'Studio payment receipt rejected' },
  booking_rescheduled: { customer: 'Your Studio booking was rescheduled', admin: 'Studio booking rescheduled' },
  gallery_available: { customer: 'Your Studio photo gallery is ready', admin: 'Studio gallery made available' },
  photo_selections_submitted: { customer: 'Your photo selections were submitted', admin: 'Studio photo selections submitted' },
  edited_photos_ready: { customer: 'Your edited Studio photographs are ready', admin: 'Studio edited photographs ready' },
};

const copy: Record<StudioNotificationType, { customer: string; admin: string }> = {
  booking_submitted: { customer: 'We have received your booking request. Our team will review it and follow up with you.', admin: 'A customer submitted a new Aleva Studio booking.' },
  booking_cancelled: { customer: 'Your Studio booking has been cancelled. Contact Aleva if you have questions.', admin: 'A Studio booking was cancelled.' },
  payment_receipt_submitted: { customer: 'We received your transfer receipt. The payment will be reflected after our team reviews it.', admin: 'A customer submitted a bank transfer receipt for review.' },
  payment_approved: { customer: 'Your payment has been confirmed. Your remaining booking balance is still due as shown in your booking details.', admin: 'A Studio booking payment was approved.' },
  payment_rejected: { customer: 'We could not approve this receipt. Please review the reason below and contact Aleva if you need help.', admin: 'A Studio transfer receipt was rejected.' },
  booking_rescheduled: { customer: 'Your Studio booking date or time has changed. Please review the updated schedule below.', admin: 'A customer rescheduled a Studio booking.' },
  gallery_available: { customer: 'Your original photographs are ready. Sign in to view the gallery and choose your photographs.', admin: 'The original photo gallery is available to the customer.' },
  photo_selections_submitted: { customer: 'We received your photo selections and will prepare the edited photographs.', admin: 'The customer submitted their photo selections.' },
  edited_photos_ready: { customer: 'Your final edited photographs are ready in your Studio gallery.', admin: 'The final edited photographs are ready for the customer.' },
};

export function buildStudioEmail(type: StudioNotificationType, payload: StudioNotificationPayload, supportEmail = ''): { subject: string; html: string } {
  const audience = payload.audience === 'admin' ? 'admin' : 'customer';
  const subject = subjectLabels[type][audience];
  const heading = audience === 'admin' ? 'Aleva Studio Update' : subject;
  const paymentAmount = payload['paymentAmount'];
  const rejectionReason = payload['rejectionReason'];
  const extras = [
    metaRow('Booking reference', escape(payload['booking_reference'])),
    metaRow('Service', escape(payload['service_name'])),
    metaRow('Date', escape(payload['booking_date'])),
    metaRow('Time', `${escape(payload['start_time'])}–${escape(payload['end_time'])}`),
    metaRow('Location', escape(payload['preferred_location'])),
    payload['number_of_people'] != null ? metaRow('People', escape(payload['number_of_people'])) : '',
    typeof paymentAmount === 'number' ? metaRow('Payment amount', `₦${paymentAmount.toLocaleString('en-NG')}`, true) : '',
    typeof rejectionReason === 'string' ? metaRow('Rejection reason', escape(rejectionReason), true) : '',
  ].join('');
  const bodyHtml = `<p style="margin:0 0 24px;font-size:15px;color:${BRAND.black};font-family:Arial,sans-serif;line-height:1.7;">${audience === 'customer' ? `Hi ${escape(payload['customer_name'])},<br><br>` : ''}${copy[type][audience]}</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${BRAND.offWhite};margin-bottom:24px"><tr><td style="padding:20px 24px"><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${extras}</table></td></tr></table>
    ${payload['special_requests'] ? `<p style="font:13px/1.6 Arial,sans-serif;color:#666">Booking note: ${escape(payload['special_requests'])}</p>` : ''}`;
  const html = emailShell({ title: subject, heading, badgeLabel: 'Studio', bodyHtml });
  return {
    subject,
    html: audience === 'customer' ? html.replace(
      'This is an internal notification. Do not reply to this email.',
      `Questions? Contact <a href="mailto:${escape(supportEmail)}" style="color:#aaa">${escape(supportEmail)}</a>`,
    ) : html,
  };
}

export function parseStudioNotificationType(value: string): StudioNotificationType | null {
  return value in subjectLabels ? value as StudioNotificationType : null;
}

