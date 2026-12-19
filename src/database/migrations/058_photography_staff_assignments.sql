ALTER TABLE studio_gallery_photos
  ADD COLUMN original_file_name TEXT NULL;

CREATE TABLE studio_photo_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES studio_bookings(id) ON DELETE CASCADE,
  gallery_id UUID NOT NULL REFERENCES studio_booking_galleries(id) ON DELETE CASCADE,
  photo_id UUID NOT NULL,
  staff_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  assigned_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','in_progress','completed','reassigned')),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ NULL,
  edited_image_url TEXT NULL,
  edited_image_public_id VARCHAR(255) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT studio_photo_assignments_photo_gallery_fkey
    FOREIGN KEY (photo_id, gallery_id) REFERENCES studio_gallery_photos(id, gallery_id) ON DELETE CASCADE,
  CONSTRAINT studio_photo_assignments_edited_pair_check
    CHECK ((edited_image_url IS NULL) = (edited_image_public_id IS NULL))
);
CREATE UNIQUE INDEX studio_photo_assignments_one_active_per_photo
  ON studio_photo_assignments(photo_id) WHERE status IN ('assigned','in_progress');
CREATE INDEX studio_photo_assignments_booking ON studio_photo_assignments(booking_id, assigned_at DESC);
CREATE INDEX studio_photo_assignments_staff ON studio_photo_assignments(staff_id, status, assigned_at DESC);

CREATE TABLE studio_photo_assignment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES studio_photo_assignments(id) ON DELETE CASCADE,
  action VARCHAR(20) NOT NULL CHECK (action IN ('assigned','reassigned','status_changed','completed')),
  previous_staff_id UUID NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  staff_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  actor_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  previous_status VARCHAR(20) NULL,
  status VARCHAR(20) NOT NULL,
  edited_image_url TEXT NULL,
  edited_image_public_id VARCHAR(255) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX studio_photo_assignment_history_assignment ON studio_photo_assignment_history(assignment_id, created_at);
