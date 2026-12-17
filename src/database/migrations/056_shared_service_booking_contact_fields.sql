ALTER TABLE service_bookings
  ADD COLUMN contact_name VARCHAR(255) NULL,
  ADD COLUMN contact_email VARCHAR(255) NULL,
  ADD COLUMN contact_phone VARCHAR(50) NULL,
  ADD COLUMN location TEXT NULL,
  ADD COLUMN special_requests TEXT NULL;
