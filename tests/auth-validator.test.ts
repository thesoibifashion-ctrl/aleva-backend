import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCodeSchema } from '../src/validators/auth.validator.js';

const validCredentials = { email: 'client@example.com', code: '121452' };

test('verify-code treats omitted, empty, and whitespace referral codes as absent', () => {
  for (const referralCode of [undefined, '', '   ']) {
    const result = verifyCodeSchema.safeParse({ ...validCredentials, referralCode });
    assert.equal(result.success, true);
    if (result.success) assert.equal(result.data.referralCode, undefined);
  }
});

test('verify-code trims and validates a non-empty referral code', () => {
  const valid = verifyCodeSchema.safeParse({ ...validCredentials, referralCode: ' ABCD ' });
  assert.equal(valid.success, true);
  if (valid.success) assert.equal(valid.data.referralCode, 'ABCD');

  const tooShort = verifyCodeSchema.safeParse({ ...validCredentials, referralCode: ' ABC ' });
  assert.equal(tooShort.success, false);
});
