ALTER TABLE studio_bookings
  ADD COLUMN items JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(items) = 'array'),
  ADD COLUMN booking_total NUMERIC(12, 2) NULL
    CHECK (booking_total IS NULL OR booking_total >= 0),
  ADD COLUMN makeup_start_date DATE NULL,
  ADD COLUMN makeup_start_time TIME NULL,
  ADD COLUMN makeup_end_date DATE NULL,
  ADD COLUMN makeup_end_time TIME NULL;

ALTER TABLE studio_booking_inspirations
  DROP CONSTRAINT studio_booking_inspirations_inspiration_id_fkey,
  ADD CONSTRAINT studio_booking_inspirations_inspiration_id_fkey
    FOREIGN KEY (inspiration_id) REFERENCES studio_inspirations(id) ON DELETE CASCADE;

ALTER TABLE studio_bookings
  DROP CONSTRAINT studio_bookings_service_id_fkey,
  ADD CONSTRAINT studio_bookings_service_id_fkey
    FOREIGN KEY (service_id) REFERENCES studio_services(id) ON DELETE SET NULL;

ALTER TABLE studio_bookings
  DROP CONSTRAINT studio_bookings_status_submission_check;

ALTER TABLE studio_bookings
  ADD CONSTRAINT studio_bookings_status_submission_check CHECK (
    (status = 'draft' AND submitted_at IS NULL) OR
    (status IN ('pending_review', 'in_progress', 'completed') AND submitted_at IS NOT NULL
      AND booking_date IS NOT NULL AND booked_start_time IS NOT NULL AND booked_end_time IS NOT NULL)
  );

CREATE TABLE studio_booking_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL UNIQUE REFERENCES studio_bookings(id) ON DELETE CASCADE,
  payment_type VARCHAR(20) NOT NULL DEFAULT 'studio' CHECK (payment_type = 'studio'),
  amount NUMERIC(12, 2) NULL CHECK (amount IS NULL OR amount >= 0),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'pending_approval', 'paid', 'rejected')),
  receipt_url TEXT NULL,
  receipt_public_id VARCHAR(255) NULL,
  payment_rejection_reason TEXT NULL,
  reviewed_by UUID NULL REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_studio_booking_payments_status
  ON studio_booking_payments (payment_status, created_at DESC);
CREATE TRIGGER studio_booking_payments_set_updated_at BEFORE UPDATE ON studio_booking_payments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Existing submitted bookings remain reviewable. Their historic prices cannot
-- be reconstructed safely, so amount remains NULL until a new booking is priced.
INSERT INTO studio_booking_payments (booking_id)
SELECT id FROM studio_bookings WHERE submitted_at IS NOT NULL
ON CONFLICT (booking_id) DO NOTHING;
