ALTER TABLE service_bookings
  ALTER COLUMN booking_reference TYPE VARCHAR(64);

ALTER TABLE service_booking_payments
  ALTER COLUMN access_code TYPE TEXT;
