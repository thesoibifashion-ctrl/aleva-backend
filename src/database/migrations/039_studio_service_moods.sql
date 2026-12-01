ALTER TABLE studio_moods
  ADD COLUMN additional_price NUMERIC(12, 2) NULL
    CHECK (additional_price IS NULL OR additional_price >= 0);

CREATE TABLE studio_service_moods (
  service_id UUID NOT NULL REFERENCES studio_services(id) ON DELETE CASCADE,
  mood_id UUID NOT NULL REFERENCES studio_moods(id) ON DELETE CASCADE,
  additional_price NUMERIC(12, 2) NULL CHECK (additional_price IS NULL OR additional_price >= 0),
  PRIMARY KEY (service_id, mood_id)
);
CREATE INDEX idx_studio_service_moods_mood ON studio_service_moods (mood_id);
