CREATE TABLE studio_booking_moods (
  booking_id UUID NOT NULL REFERENCES studio_bookings(id) ON DELETE CASCADE,
  mood_id UUID NOT NULL REFERENCES studio_moods(id),
  PRIMARY KEY (booking_id, mood_id)
);

CREATE INDEX idx_studio_booking_moods_mood ON studio_booking_moods (mood_id);
