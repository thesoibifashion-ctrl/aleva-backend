ALTER TABLE studio_booking_calendar_sync
  DROP CONSTRAINT studio_booking_calendar_sync_pkey,
  DROP CONSTRAINT studio_booking_calendar_sync_booking_id_fkey;

ALTER TABLE studio_booking_calendar_sync
  ADD COLUMN booking_type VARCHAR(30) NOT NULL DEFAULT 'studio',
  ADD CONSTRAINT studio_booking_calendar_sync_booking_type_check
    CHECK (booking_type IN ('studio', 'makeup', 'videography', 'rentals')),
  ADD CONSTRAINT studio_booking_calendar_sync_pkey PRIMARY KEY (booking_type, booking_id);
