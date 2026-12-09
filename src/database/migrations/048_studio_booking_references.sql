ALTER TABLE studio_bookings
  ADD COLUMN booking_reference VARCHAR(32);

WITH ranked_bookings AS (
  SELECT id,
    EXTRACT(YEAR FROM created_at AT TIME ZONE 'UTC')::INTEGER AS booking_year,
    ROW_NUMBER() OVER (
      PARTITION BY EXTRACT(YEAR FROM created_at AT TIME ZONE 'UTC')
      ORDER BY created_at, id
    ) AS year_sequence
  FROM studio_bookings
)
UPDATE studio_bookings AS bookings
SET booking_reference = 'ALV-' || ranked_bookings.booking_year::TEXT || '-'
  || LPAD(ranked_bookings.year_sequence::TEXT,
    GREATEST(4, LENGTH(ranked_bookings.year_sequence::TEXT)), '0')
FROM ranked_bookings
WHERE bookings.id = ranked_bookings.id
  AND bookings.booking_reference IS NULL;

CREATE TABLE studio_booking_reference_counters (
  booking_year INTEGER PRIMARY KEY,
  last_value BIGINT NOT NULL CHECK (last_value > 0)
);

INSERT INTO studio_booking_reference_counters (booking_year, last_value)
SELECT EXTRACT(YEAR FROM created_at AT TIME ZONE 'UTC')::INTEGER,
  MAX(SUBSTRING(booking_reference FROM 'ALV-[0-9]{4}-([0-9]+)$')::BIGINT)
FROM studio_bookings
GROUP BY EXTRACT(YEAR FROM created_at AT TIME ZONE 'UTC');

ALTER TABLE studio_bookings
  ALTER COLUMN booking_reference SET NOT NULL;

CREATE UNIQUE INDEX idx_studio_bookings_booking_reference
  ON studio_bookings (booking_reference);

CREATE FUNCTION assign_studio_booking_reference()
RETURNS TRIGGER AS $$
DECLARE
  reference_year INTEGER;
  reference_sequence BIGINT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.booking_reference := OLD.booking_reference;
    RETURN NEW;
  END IF;

  reference_year := EXTRACT(YEAR FROM CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::INTEGER;
  INSERT INTO studio_booking_reference_counters (booking_year, last_value)
  VALUES (reference_year, 1)
  ON CONFLICT (booking_year)
  DO UPDATE SET last_value = studio_booking_reference_counters.last_value + 1
  RETURNING last_value INTO reference_sequence;

  NEW.booking_reference := 'ALV-' || reference_year::TEXT || '-'
    || LPAD(reference_sequence::TEXT, GREATEST(4, LENGTH(reference_sequence::TEXT)), '0');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER studio_bookings_assign_reference
  BEFORE INSERT OR UPDATE ON studio_bookings
  FOR EACH ROW EXECUTE FUNCTION assign_studio_booking_reference();
