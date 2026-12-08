-- The inline status CHECK from migration 033 remained in place after later
-- migrations widened the submission-state constraint. Keep a bounded set of
-- supported values while allowing every status understood by the backend.
ALTER TABLE studio_bookings
  DROP CONSTRAINT IF EXISTS studio_bookings_status_check;

ALTER TABLE studio_bookings
  ADD CONSTRAINT studio_bookings_status_check
  CHECK (status IN ('draft', 'pending_review', 'in_progress', 'completed'));
