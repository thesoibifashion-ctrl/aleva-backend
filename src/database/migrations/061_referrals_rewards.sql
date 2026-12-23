ALTER TABLE profiles ADD COLUMN referral_code VARCHAR(16);
UPDATE profiles SET referral_code = upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 12)) WHERE role = 'customer';
CREATE UNIQUE INDEX profiles_referral_code_unique ON profiles(referral_code) WHERE referral_code IS NOT NULL;
ALTER TABLE profiles ALTER COLUMN referral_code SET DEFAULT upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));

CREATE TABLE referral_program_settings (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  attribution_enabled BOOLEAN NOT NULL DEFAULT true,
  attribution_duration_days INTEGER NULL DEFAULT 730 CHECK (attribution_duration_days IS NULL OR attribution_duration_days > 0),
  reward_type VARCHAR(20) NOT NULL DEFAULT 'percentage' CHECK (reward_type IN ('percentage','fixed')),
  reward_value NUMERIC(12,2) NOT NULL DEFAULT 10 CHECK (reward_value > 0),
  reward_expiry_days INTEGER NULL DEFAULT 730 CHECK (reward_expiry_days IS NULL OR reward_expiry_days > 0),
  updated_by UUID NULL REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO referral_program_settings(singleton) VALUES (true);
CREATE TRIGGER referral_program_settings_set_updated_at BEFORE UPDATE ON referral_program_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE customer_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  referred_id UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE RESTRICT,
  referral_code VARCHAR(16) NOT NULL,
  attributed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attribution_expires_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (referrer_id <> referred_id)
);
CREATE INDEX customer_referrals_referrer_created_idx ON customer_referrals(referrer_id, created_at DESC);

CREATE TABLE referral_rewards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id UUID NOT NULL REFERENCES customer_referrals(id) ON DELETE RESTRICT,
  referrer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  referred_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  booking_type VARCHAR(30) NOT NULL CHECK (booking_type IN ('studio','shared_service')),
  studio_booking_id UUID NULL REFERENCES studio_bookings(id) ON DELETE RESTRICT,
  shared_service_booking_id UUID NULL REFERENCES service_bookings(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','granted','redeemed','expired','revoked')),
  qualifying_amount NUMERIC(12,2) NOT NULL CHECK (qualifying_amount >= 0),
  reward_type VARCHAR(20) NOT NULL CHECK (reward_type IN ('percentage','fixed')),
  reward_rate NUMERIC(12,2) NOT NULL CHECK (reward_rate > 0),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  remaining_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (remaining_amount >= 0),
  granted_at TIMESTAMPTZ NULL,
  expires_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  revoked_by UUID NULL REFERENCES profiles(id) ON DELETE SET NULL,
  revocation_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((booking_type='studio' AND studio_booking_id IS NOT NULL AND shared_service_booking_id IS NULL) OR
         (booking_type='shared_service' AND shared_service_booking_id IS NOT NULL AND studio_booking_id IS NULL)),
  UNIQUE(studio_booking_id), UNIQUE(shared_service_booking_id)
);
CREATE UNIQUE INDEX referral_rewards_one_granted_per_referred_idx ON referral_rewards(referred_id)
  WHERE status IN ('granted','redeemed','expired');
CREATE INDEX referral_rewards_owner_status_idx ON referral_rewards(referrer_id,status,created_at DESC);
CREATE TRIGGER referral_rewards_set_updated_at BEFORE UPDATE ON referral_rewards FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE reward_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reward_id UUID NOT NULL REFERENCES referral_rewards(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  transaction_type VARCHAR(20) NOT NULL CHECK (transaction_type IN ('grant','redemption','expiry','revocation')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  studio_payment_id UUID NULL REFERENCES studio_booking_payments(id) ON DELETE RESTRICT,
  shared_service_payment_id UUID NULL REFERENCES service_booking_payments(id) ON DELETE RESTRICT,
  idempotency_key VARCHAR(120) NULL UNIQUE,
  reason TEXT NULL,
  actor_id UUID NULL REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((studio_payment_id IS NOT NULL)::int + (shared_service_payment_id IS NOT NULL)::int <= 1)
);
CREATE INDEX reward_transactions_customer_created_idx ON reward_transactions(customer_id,created_at DESC);

ALTER TABLE studio_booking_payments DROP CONSTRAINT IF EXISTS studio_booking_payments_payment_method_check;
ALTER TABLE studio_booking_payments ADD CONSTRAINT studio_booking_payments_payment_method_check CHECK (payment_method IN ('bank_transfer','paystack','rewards'));
ALTER TABLE service_booking_payments DROP CONSTRAINT IF EXISTS service_booking_payments_payment_method_check;
ALTER TABLE service_booking_payments ADD CONSTRAINT service_booking_payments_payment_method_check CHECK (payment_method IN ('bank_transfer','paystack','rewards'));

CREATE TABLE referral_oauth_states (
  state_hash VARCHAR(64) PRIMARY KEY,
  referral_code VARCHAR(16) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE reward_redemption_requests (
  idempotency_key VARCHAR(120) PRIMARY KEY,
  customer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  booking_type VARCHAR(30) NOT NULL CHECK (booking_type IN ('studio','shared_service')),
  booking_id UUID NOT NULL,
  payment_id UUID NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
