ALTER TABLE studio_booking_galleries
  ADD COLUMN IF NOT EXISTS draft_selection_saved_at TIMESTAMPTZ NULL;

CREATE TABLE IF NOT EXISTS studio_gallery_photo_drafts (
  gallery_id UUID NOT NULL REFERENCES studio_booking_galleries(id) ON DELETE CASCADE,
  original_photo_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (gallery_id, original_photo_id),
  CONSTRAINT studio_gallery_photo_drafts_photo_gallery_fkey
    FOREIGN KEY (original_photo_id, gallery_id)
    REFERENCES studio_gallery_photos(id, gallery_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_studio_gallery_photo_drafts_gallery
  ON studio_gallery_photo_drafts (gallery_id, created_at);

-- Preserve selections already saved by customers on galleries that have not
-- been submitted yet. New saves go to the draft table from this migration on.
INSERT INTO studio_gallery_photo_drafts (gallery_id, original_photo_id, created_at)
SELECT s.gallery_id, s.original_photo_id, s.selected_at
FROM studio_gallery_photo_selections s
JOIN studio_booking_galleries g ON g.id = s.gallery_id
WHERE g.selection_submitted_at IS NULL
ON CONFLICT (gallery_id, original_photo_id) DO NOTHING;

UPDATE studio_booking_galleries g
SET draft_selection_saved_at = COALESCE(
  g.draft_selection_saved_at,
  (SELECT MAX(s.selected_at) FROM studio_gallery_photo_selections s WHERE s.gallery_id = g.id),
  now()
)
WHERE g.selection_submitted_at IS NULL
  AND EXISTS (SELECT 1 FROM studio_gallery_photo_selections s WHERE s.gallery_id = g.id);
