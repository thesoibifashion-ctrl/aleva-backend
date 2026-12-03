import assert from 'node:assert/strict';
import test from 'node:test';
import { studioCalendarDateTime } from '../src/utils/studioCalendarTime.js';

test('Studio Calendar timestamps use the configured Lagos offset, independent of server timezone', () => {
  assert.equal(studioCalendarDateTime('2026-12-03', '09:00', 'Africa/Lagos'), '2026-12-03T09:00:00+01:00');
});

test('Studio Calendar timestamps support UTC and daylight-saving timezone offsets', () => {
  assert.equal(studioCalendarDateTime('2026-12-03', '09:00', 'UTC'), '2026-12-03T09:00:00Z');
  assert.equal(studioCalendarDateTime('2026-07-03', '09:00', 'America/New_York'), '2026-07-03T09:00:00-04:00');
});
