CREATE TABLE makeup_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(255) NOT NULL UNIQUE,
  description TEXT NULL,
  starting_price NUMERIC(12, 2) NULL CHECK (starting_price IS NULL OR starting_price >= 0),
  duration_minutes INTEGER NULL CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  images JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(images) = 'array'),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_makeup_services_public ON makeup_services (sort_order, name) WHERE is_active = true;
CREATE TRIGGER makeup_services_set_updated_at BEFORE UPDATE ON makeup_services
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
