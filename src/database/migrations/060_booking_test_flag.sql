ALTER TABLE studio_bookings
  ADD COLUMN is_test BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE service_bookings
  ADD COLUMN is_test BOOLEAN NOT NULL DEFAULT false;

-- Preserve every existing booking and its related data while moving the
-- historical dataset out of normal operational views.
UPDATE studio_bookings SET is_test = true;
UPDATE service_bookings SET is_test = true;
