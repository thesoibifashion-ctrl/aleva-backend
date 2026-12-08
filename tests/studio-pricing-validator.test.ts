import test from 'node:test';
import assert from 'node:assert/strict';
import { createPricingOptionSchema, createPricingPackageSchema, createPricingAddonSchema } from '../src/validators/studio-pricing.validator.js';
import { createDirectStudioBookingSchema } from '../src/validators/studio-booking.validator.js';

const serviceId = '11111111-1111-4111-8111-111111111111';
const optionId = '22222222-2222-4222-8222-222222222222';
const packageId = '33333333-3333-4333-8333-333333333333';
const addonId = '44444444-4444-4444-8444-444444444444';

test('pricing options and packages accept service-specific configurable structures', () => {
  assert.equal(createPricingOptionSchema.safeParse({ name: 'Custom category', slug: 'custom-category', isActive: true, sortOrder: 2 }).success, true);
  const parsed = createPricingPackageSchema.safeParse({
    name: 'Three outfits', outfitCount: 3, price: 123456, includedSoftCopyCount: 20,
    inclusions: [{ name: 'Custom inclusion', description: 'Admin configured', sortOrder: 0 }],
  });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.price, 123456);
});

test('package inclusion update IDs must be unique and add-ons enforce package scope', () => {
  assert.equal(createPricingPackageSchema.safeParse({ name: 'Pack', price: 1, inclusions: [
    { id: addonId, name: 'One' }, { id: addonId, name: 'Duplicate' },
  ] }).success, false);
  assert.equal(createPricingAddonSchema.safeParse({ name: 'Addon', price: 1, packageId }).success, false);
  assert.equal(createPricingAddonSchema.safeParse({ name: 'Addon', price: 1, pricingOptionId: optionId, packageId }).success, true);
});

test('booking payload selects database records and cannot submit client supplied pricing', () => {
  const result = createDirectStudioBookingSchema.safeParse({
    serviceId, pricingOptionId: optionId, pricingPackageId: packageId, pricingAddonIds: [addonId],
    inspirationIds: [], moodIds: [], makeupServiceIds: [], bookingDate: '2030-05-01', bookedStartTime: '10:00',
    preferredLocation: 'Studio', numberOfPeople: 1,
  });
  assert.equal(result.success, true);
  const withPrice = createDirectStudioBookingSchema.safeParse({
    serviceId, pricingOptionId: optionId, pricingPackageId: packageId, price: 1,
    inspirationIds: [], moodIds: [], makeupServiceIds: [], bookingDate: '2030-05-01', bookedStartTime: '10:00',
    preferredLocation: 'Studio', numberOfPeople: 1,
  });
  assert.equal(withPrice.success, true);
  if (withPrice.success) assert.equal('price' in withPrice.data, false);
});
