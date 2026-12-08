CREATE TABLE studio_pricing_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES studio_services(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(255) NULL,
  description TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (service_id, slug),
  UNIQUE (id, service_id)
);
CREATE INDEX idx_studio_pricing_options_public ON studio_pricing_options(service_id, sort_order, name) WHERE is_active = true;
CREATE TRIGGER studio_pricing_options_set_updated_at BEFORE UPDATE ON studio_pricing_options
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE studio_pricing_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pricing_option_id UUID NOT NULL REFERENCES studio_pricing_options(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(255) NULL,
  description TEXT NULL,
  outfit_count INTEGER NULL CHECK (outfit_count IS NULL OR outfit_count >= 0),
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  included_soft_copy_count INTEGER NOT NULL DEFAULT 0 CHECK (included_soft_copy_count >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pricing_option_id, slug),
  UNIQUE (id, pricing_option_id)
);
CREATE INDEX idx_studio_pricing_packages_public ON studio_pricing_packages(pricing_option_id, sort_order, name) WHERE is_active = true;
CREATE TRIGGER studio_pricing_packages_set_updated_at BEFORE UPDATE ON studio_pricing_packages
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE studio_pricing_package_inclusions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id UUID NOT NULL REFERENCES studio_pricing_packages(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  description TEXT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_studio_package_inclusions_order ON studio_pricing_package_inclusions(package_id, sort_order, id);
CREATE TRIGGER studio_pricing_package_inclusions_set_updated_at BEFORE UPDATE ON studio_pricing_package_inclusions
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE studio_pricing_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES studio_services(id) ON DELETE CASCADE,
  pricing_option_id UUID NULL,
  package_id UUID NULL,
  name VARCHAR(255) NOT NULL,
  description TEXT NULL,
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (pricing_option_id, service_id) REFERENCES studio_pricing_options(id, service_id) ON DELETE CASCADE,
  FOREIGN KEY (package_id, pricing_option_id) REFERENCES studio_pricing_packages(id, pricing_option_id) ON DELETE CASCADE,
  CHECK (package_id IS NULL OR pricing_option_id IS NOT NULL)
);
CREATE INDEX idx_studio_pricing_addons_service ON studio_pricing_addons(service_id, sort_order, name) WHERE is_active = true;
CREATE TRIGGER studio_pricing_addons_set_updated_at BEFORE UPDATE ON studio_pricing_addons
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE studio_bookings
  ADD COLUMN pricing_option_id UUID NULL REFERENCES studio_pricing_options(id) ON DELETE SET NULL,
  ADD COLUMN pricing_package_id UUID NULL REFERENCES studio_pricing_packages(id) ON DELETE SET NULL,
  ADD COLUMN pricing_addon_ids JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(pricing_addon_ids) = 'array');
CREATE INDEX idx_studio_bookings_pricing_package ON studio_bookings(pricing_package_id) WHERE pricing_package_id IS NOT NULL;
