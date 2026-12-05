import assert from 'node:assert/strict';
import test from 'node:test';
import { createDirectStudioBookingSchema } from '../src/validators/studio-booking.validator.js';
import { assertStudioMoodSelection } from '../src/utils/studio-mood-selection.js';

const firstMoodId = '37a98e0a-f60f-4622-a7e1-bf314d3804de';
const secondMoodId = '47a98e0a-f60f-4622-a7e1-bf314d3804de';
const validRequest = {
  serviceId: 'd0bffb1c-eb73-4f14-812f-7be3715787b5',
  moodIds: [firstMoodId, secondMoodId],
  inspirationIds: [],
  makeupServiceIds: [],
  bookingDate: '2027-01-12',
  bookedStartTime: '09:00',
  preferredLocation: 'Lagos',
  numberOfPeople: 1,
};

test('studio booking request accepts multiple mood UUIDs in moodIds', () => {
  const parsed = createDirectStudioBookingSchema.safeParse(validRequest);
  assert.equal(parsed.success, true);
  if (parsed.success) assert.deepEqual(parsed.data.moodIds, [firstMoodId, secondMoodId]);
  assertStudioMoodSelection([firstMoodId, secondMoodId], [firstMoodId, secondMoodId], [firstMoodId, secondMoodId]);
});

test('studio booking request rejects malformed mood UUIDs', () => {
  const parsed = createDirectStudioBookingSchema.safeParse({ ...validRequest, moodIds: ['not-a-uuid'] });
  assert.equal(parsed.success, false);
});

test('inactive mood selection is rejected', () => {
  assert.throws(() => assertStudioMoodSelection([firstMoodId], [], [firstMoodId]), /inactive or not associated/);
});

test('mood associated with another service is rejected', () => {
  assert.throws(() => assertStudioMoodSelection([firstMoodId], [firstMoodId], []), /inactive or not associated/);
});

test('partial multi-mood match is rejected', () => {
  assert.throws(() => assertStudioMoodSelection([firstMoodId, secondMoodId], [firstMoodId, secondMoodId], [firstMoodId]), /inactive or not associated/);
});
