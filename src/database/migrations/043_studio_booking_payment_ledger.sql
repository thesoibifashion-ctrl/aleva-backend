ALTER TABLE studio_services
  ADD COLUMN included_photo_count INTEGER NOT NULL DEFAULT 0
    CHECK (included_photo_count >= 0);

UPDATE studio_services
SET included_photo_count = COALESCE(estimated_photo_count, 0);

ALTER TABLE studio_bookings
  ADD COLUMN shoot_cost_snapshot NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (shoot_cost_snapshot >= 0),
  ADD COLUMN initial_deposit_required NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (initial_deposit_required >= 0),
  ADD COLUMN included_photo_allowance_snapshot INTEGER NOT NULL DEFAULT 0
    CHECK (included_photo_allowance_snapshot >= 0),
  ADD COLUMN additional_photo_count INTEGER NOT NULL DEFAULT 0
    CHECK (additional_photo_count >= 0),
  ADD COLUMN additional_photo_rate_snapshot NUMERIC(12, 2) NOT NULL DEFAULT 3000
    CHECK (additional_photo_rate_snapshot >= 0),
  ADD COLUMN additional_photo_charges NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (additional_photo_charges >= 0);

UPDATE studio_bookings b
SET shoot_cost_snapshot = COALESCE(b.booking_total, 0),
    initial_deposit_required = ROUND(COALESCE(b.booking_total, 0) * 0.20, 2),
    included_photo_allowance_snapshot = COALESCE(s.included_photo_count, 0)
FROM studio_services s
WHERE s.id = b.service_id;

UPDATE studio_bookings
SET shoot_cost_snapshot = COALESCE(booking_total, 0),
    initial_deposit_required = ROUND(COALESCE(booking_total, 0) * 0.20, 2)
WHERE service_id IS NULL;

ALTER TABLE studio_booking_payments
  DROP CONSTRAINT studio_booking_payments_booking_id_key,
  DROP CONSTRAINT studio_booking_payments_payment_status_check,
  ADD COLUMN payment_method VARCHAR(20) NOT NULL DEFAULT 'bank_transfer'
    CHECK (payment_method IN ('bank_transfer', 'paystack')),
  ADD COLUMN payment_reference VARCHAR(255),
  ADD COLUMN submitted_at TIMESTAMPTZ NULL,
  ADD COLUMN approved_at TIMESTAMPTZ NULL,
  ADD COLUMN authorization_url TEXT NULL,
  ADD COLUMN access_code VARCHAR(255) NULL,
  ADD CONSTRAINT studio_booking_payments_payment_status_check
    CHECK (payment_status IN ('unpaid', 'initializing', 'pending', 'pending_approval', 'paid', 'rejected', 'failed'));

UPDATE studio_booking_payments
SET payment_reference = 'LEGACY-' || id::text,
    submitted_at = CASE
      WHEN payment_status IN ('pending_approval', 'paid', 'rejected') OR receipt_url IS NOT NULL
        THEN COALESCE(reviewed_at, updated_at)
      ELSE NULL
    END,
    approved_at = CASE WHEN payment_status = 'paid' THEN COALESCE(reviewed_at, updated_at) ELSE NULL END;

DELETE FROM studio_booking_payments
WHERE payment_status = 'unpaid' AND receipt_url IS NULL AND receipt_public_id IS NULL;

ALTER TABLE studio_booking_payments
  ALTER COLUMN payment_reference SET NOT NULL;

CREATE UNIQUE INDEX idx_studio_booking_payments_reference
  ON studio_booking_payments (payment_reference);
CREATE INDEX idx_studio_booking_payments_booking_created
  ON studio_booking_payments (booking_id, created_at DESC);

CREATE TABLE studio_booking_payment_allocations (
  payment_id UUID NOT NULL REFERENCES studio_booking_payments(id) ON DELETE CASCADE,
  component VARCHAR(30) NOT NULL CHECK (component IN ('shoot', 'additional_photos')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (payment_id, component)
);
CREATE INDEX idx_studio_booking_payment_allocations_component
  ON studio_booking_payment_allocations (component, payment_id);

INSERT INTO studio_booking_payment_allocations (payment_id, component, amount)
SELECT p.id, 'shoot', LEAST(p.amount, b.shoot_cost_snapshot)
FROM studio_booking_payments p
JOIN studio_bookings b ON b.id = p.booking_id
WHERE p.amount > 0 AND p.payment_status IN ('initializing', 'pending', 'pending_approval', 'paid')
ON CONFLICT (payment_id, component) DO NOTHING;
