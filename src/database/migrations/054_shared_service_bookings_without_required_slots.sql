-- New shared-service bookings carry their requested date/time directly. Keep
-- existing slot/date references and rows intact for older bookings and admin.
ALTER TABLE service_bookings
  ALTER COLUMN availability_date_id DROP NOT NULL,
  ALTER COLUMN availability_slot_id DROP NOT NULL;
