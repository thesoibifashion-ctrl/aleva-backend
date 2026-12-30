ALTER TABLE studio_pricing_addons
  ADD COLUMN images JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(images) = 'array');
