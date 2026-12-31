import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateReferralRewardAmount, isReferralBookingEligible } from '../src/services/referral-rewards.service.js';

const source=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('referral migration enforces one referrer and records defaults and reward ledger constraints',()=>{
 const sql=source('../src/database/migrations/061_referrals_rewards.sql');
 assert.match(sql,/referral_code VARCHAR\(16\)/);
 assert.match(sql,/attribution_duration_days INTEGER NULL DEFAULT 730/);
 assert.match(sql,/reward_type VARCHAR\(20\) NOT NULL DEFAULT 'percentage'/);
 assert.match(sql,/reward_value NUMERIC\(12,2\) NOT NULL DEFAULT 10/);
 assert.match(sql,/reward_expiry_days INTEGER NULL DEFAULT 730/);
 assert.match(sql,/referred_id UUID NOT NULL UNIQUE/);
 assert.match(sql,/UNIQUE\(studio_booking_id\), UNIQUE\(shared_service_booking_id\)/);
});

test('referral code allocation uses 64-bit candidates and retries only code uniqueness collisions',()=>{
 const service=source('../src/services/referral-rewards.service.ts');
 const migration=source('../src/database/migrations/069_referral_code_entropy.sql');
 assert.match(service,/randomBytes\(8\)\.toString\("hex"\)\.toUpperCase\(\)/);
 assert.match(service,/WHERE id=\$1 RETURNING referral_code/);
 assert.match(service,/databaseError\.code === "23505" && databaseError\.constraint === "profiles_referral_code_unique"/);
 assert.match(service,/AppError\.notFound\("Profile not found"\)/);
 assert.match(service,/WHERE referral_code=upper\(\$1\) AND is_active=true/);
 assert.match(service,/\[referrals\] Referral code allocation database error/);
 assert.match(migration,/gen_random_bytes\(8\).*1, 16/s);
});

test('referral overview sums grant amounts from reward transactions',()=>{
 const service=source('../src/services/referral-rewards.service.ts');
 assert.match(service,/sum\(t\.amount\).*FROM reward_transactions t JOIN referral_rewards rw/);
});

test('auth validates and persists attribution for email and Google login without trusting timestamps',()=>{
 const validator=source('../src/validators/auth.validator.ts');
 const auth=source('../src/services/auth.service.ts');
 const controller=source('../src/controllers/auth.controller.ts');
 assert.match(validator,/referralCode: z\.preprocess[\s\S]*z\.string\(\)\.trim\(\)\.min\(4\)\.max\(16\)\.optional\(\)/);
 assert.match(auth,/await attributeReferral\(user\.id, referralCode\)/g);
 assert.match(controller,/createGoogleReferralState/);
 assert.match(controller,/consumeGoogleReferralState/);
});

test('booking completion and final payment transitions share idempotent reward qualification',()=>{
 const studio=source('../src/repositories/studio-booking.repository.ts');
 const shared=source('../src/repositories/shared-service-booking.repository.ts');
 const service=source('../src/services/referral-rewards.service.ts');
 assert.match(studio,/grantEligibleReferralReward\(client,'studio',id\)/);
 assert.match(studio,/grantEligibleReferralReward\(client,'studio',payment\.booking_id\)/);
 assert.match(shared,/grantEligibleReferralReward\(client,'shared_service',bookingId\)/);
 assert.match(service,/input\.status\s*===\s*["']completed["']/);
 assert.match(service,/b\.is_test/);
 assert.match(service,/attribution_expires_at IS NULL OR r\.attribution_expires_at>=now\(\)/);
});

test('reward credit uses booking payment rows and locks available reward lots',()=>{
 const service=source('../src/services/referral-rewards.service.ts');
 assert.match(service,/FOR UPDATE\",\s*\[customerId\],/);
 assert.match(service,/payment_method,payment_reference,amount,actual_amount,payment_status/);
 assert.match(service,/reward_redemption_requests/);
 assert.match(service,/studio_booking_payment_allocations/);
 assert.match(service,/transaction_type,amount/);
});

test('referral and reward APIs are authenticated and admin revocation requires a reason',()=>{
 const routes=source('../src/routes/referral-rewards.routes.ts');
 const controller=source('../src/controllers/referral-rewards.controller.ts');
 assert.match(routes,/customer\.use\(requireAuth\)/);
 assert.match(routes,/admin\.use\(requireAuth,requireRole\('admin','super_admin'\)\)/);
 assert.doesNotMatch(controller,/Customer referrals are only available to customer accounts/);
 assert.match(controller,/reason:z\.string\(\)\.trim\(\)\.min\(1\)/);
});

test('reward calculations use the full booking price and eligibility requires paid completed non-test bookings',()=>{
 assert.equal(calculateReferralRewardAmount(100_000,'percentage',10),10_000);
 assert.equal(calculateReferralRewardAmount(100_000,'fixed',2_500),2_500);
 assert.equal(calculateReferralRewardAmount(1_003.33,'percentage',10.5),105.35);
 assert.equal(isReferralBookingEligible({status:'completed',isTest:false,total:100,paid:100}),true);
 assert.equal(isReferralBookingEligible({status:'completed',isTest:false,total:100,paid:99.99}),false);
 assert.equal(isReferralBookingEligible({status:'in_progress',isTest:false,total:100,paid:100}),false);
 assert.equal(isReferralBookingEligible({status:'completed',isTest:true,total:100,paid:100}),false);
});
