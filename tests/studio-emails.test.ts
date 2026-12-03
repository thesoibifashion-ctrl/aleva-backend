import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStudioEmail } from '../src/utils/studioEmails.js';

test('Studio payment rejection email includes the rejection reason and escapes untrusted text', () => {
  const email = buildStudioEmail('payment_rejected', {
    audience: 'customer', customer_name: '<script>alert(1)</script>',
    booking_reference: 'ST-ABC123', service_name: 'Portraits', booking_date: '2026-12-03',
    start_time: '09:00', end_time: '10:00', paymentAmount: 15000,
    rejectionReason: '<img src=x onerror=alert(1)>',
  }, 'help@example.com');
  assert.match(email.subject, /payment/i);
  assert.match(email.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(email.html, /<img src=x onerror/);
  assert.match(email.html, /help@example\.com/);
});

test('Studio admin email template contains booking identification and not customer recipient controls', () => {
  const email = buildStudioEmail('booking_submitted', {
    audience: 'admin', booking_reference: 'ST-ABC123', service_name: 'Portraits',
    booking_date: '2026-12-03', start_time: '09:00', end_time: '10:00',
  });
  assert.match(email.subject, /new studio booking/i);
  assert.match(email.html, /ST-ABC123/);
  assert.doesNotMatch(email.html, /mailto:/);
});
