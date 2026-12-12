CREATE TABLE service_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_reference VARCHAR(40) NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  service_id UUID NOT NULL,
  service_type VARCHAR(20) NOT NULL CHECK (service_type IN ('makeup', 'videography', 'rentals')),
  availability_date_id UUID NOT NULL,
  availability_slot_id UUID NOT NULL,
  booking_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  number_of_people INTEGER NULL CHECK (number_of_people IS NULL OR number_of_people > 0),
  duration_hours NUMERIC(6, 2) NULL CHECK (duration_hours IS NULL OR duration_hours > 0),
  rental_quantity INTEGER NULL CHECK (rental_quantity IS NULL OR rental_quantity > 0),
  items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  booking_total NUMERIC(12, 2) NOT NULL CHECK (booking_total >= 0),
  initial_deposit_required NUMERIC(12, 2) NOT NULL CHECK (initial_deposit_required >= 0),
  notes TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'in_progress', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT service_bookings_service_fkey FOREIGN KEY (service_id, service_type)
    REFERENCES shared_services(id, service_type) ON DELETE RESTRICT,
  CONSTRAINT service_bookings_slot_fkey FOREIGN KEY (availability_slot_id, service_id, service_type, booking_date)
    REFERENCES shared_service_availability_slots(id, service_id, service_type, availability_date) ON DELETE RESTRICT,
  CONSTRAINT service_bookings_date_fkey FOREIGN KEY (availability_date_id, service_id, service_type, booking_date)
    REFERENCES shared_service_availability_dates(id, service_id, service_type, availability_date) ON DELETE RESTRICT,
  CONSTRAINT service_bookings_time_order CHECK (end_time > start_time),
  CONSTRAINT service_bookings_service_type_fields_check CHECK (
    (service_type = 'makeup' AND number_of_people IS NOT NULL AND duration_hours IS NULL AND rental_quantity IS NULL) OR
    (service_type = 'videography' AND number_of_people IS NULL AND duration_hours IS NOT NULL AND rental_quantity IS NULL) OR
    (service_type = 'rentals' AND number_of_people IS NULL AND duration_hours IS NULL AND rental_quantity IS NOT NULL)
  )
);
CREATE INDEX idx_service_bookings_customer ON service_bookings(customer_id, created_at DESC);
CREATE INDEX idx_service_bookings_resource_time ON service_bookings(service_id, booking_date, start_time, end_time)
  WHERE status <> 'cancelled';
CREATE TRIGGER service_bookings_set_updated_at BEFORE UPDATE ON service_bookings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE service_booking_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES service_bookings(id) ON DELETE CASCADE,
  payment_method VARCHAR(20) NOT NULL CHECK (payment_method IN ('bank_transfer', 'paystack')),
  payment_reference VARCHAR(255) NOT NULL UNIQUE,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  actual_amount NUMERIC(12, 2) NULL CHECK (actual_amount IS NULL OR actual_amount > 0),
  payment_status VARCHAR(20) NOT NULL CHECK (payment_status IN ('initializing', 'pending', 'pending_approval', 'paid', 'rejected', 'failed')),
  receipt_url TEXT NULL,
  receipt_public_id VARCHAR(255) NULL,
  authorization_url TEXT NULL,
  access_code VARCHAR(255) NULL,
  payment_rejection_reason TEXT NULL,
  reviewed_by UUID NULL REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  approved_at TIMESTAMPTZ NULL,
  submitted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_service_booking_payments_booking_created ON service_booking_payments(booking_id, created_at DESC);
CREATE INDEX idx_service_booking_payments_active ON service_booking_payments(booking_id, payment_status)
  WHERE payment_status IN ('initializing', 'pending', 'pending_approval');
CREATE TRIGGER service_booking_payments_set_updated_at BEFORE UPDATE ON service_booking_payments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
