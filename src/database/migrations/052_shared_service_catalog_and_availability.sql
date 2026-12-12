-- Generalize the existing Makeup catalog in place so Makeup data and IDs stay
-- intact while Videography and Rentals share the same isolated service model.
ALTER TABLE makeup_services RENAME TO shared_services;
ALTER TABLE shared_services ADD COLUMN service_type VARCHAR(20) NOT NULL DEFAULT 'makeup'
  CHECK (service_type IN ('makeup', 'videography', 'rentals'));
ALTER TABLE shared_services ADD COLUMN available_quantity INTEGER NULL
  CHECK (available_quantity IS NULL OR available_quantity > 0);
ALTER TABLE shared_services ADD CONSTRAINT shared_services_rental_quantity_check
  CHECK (service_type <> 'rentals' OR available_quantity IS NOT NULL);
ALTER TABLE shared_services DROP CONSTRAINT IF EXISTS makeup_services_slug_key;
ALTER TABLE shared_services ADD CONSTRAINT shared_services_type_slug_key UNIQUE (service_type, slug);
ALTER TABLE shared_services ADD CONSTRAINT shared_services_id_type_key UNIQUE (id, service_type);
ALTER INDEX IF EXISTS idx_makeup_services_public RENAME TO idx_shared_services_public;
ALTER TRIGGER makeup_services_set_updated_at ON shared_services RENAME TO shared_services_set_updated_at;

CREATE TABLE shared_service_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL,
  service_type VARCHAR(20) NOT NULL CHECK (service_type IN ('makeup', 'videography', 'rentals')),
  name VARCHAR(255) NOT NULL,
  description TEXT NULL,
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT shared_service_addons_service_type_fkey
    FOREIGN KEY (service_id, service_type) REFERENCES shared_services(id, service_type) ON DELETE CASCADE,
  CONSTRAINT shared_service_addons_id_service_unique UNIQUE (id, service_id, service_type)
);
CREATE INDEX idx_shared_service_addons_service ON shared_service_addons(service_type, service_id, sort_order, name);
CREATE TRIGGER shared_service_addons_set_updated_at BEFORE UPDATE ON shared_service_addons
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE shared_service_availability_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL,
  service_type VARCHAR(20) NOT NULL CHECK (service_type IN ('makeup', 'videography', 'rentals')),
  availability_date DATE NOT NULL,
  is_open BOOLEAN NOT NULL DEFAULT true,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT shared_service_availability_service_fkey
    FOREIGN KEY (service_id, service_type) REFERENCES shared_services(id, service_type) ON DELETE CASCADE,
  CONSTRAINT shared_service_availability_date_unique UNIQUE(service_id, availability_date),
  CONSTRAINT shared_service_availability_id_scope_unique UNIQUE(id, service_id, service_type, availability_date)
);
CREATE INDEX idx_shared_service_availability_range
  ON shared_service_availability_dates(service_type, service_id, availability_date, is_open);
CREATE TRIGGER shared_service_availability_dates_set_updated_at BEFORE UPDATE ON shared_service_availability_dates
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE shared_service_availability_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  availability_date_id UUID NOT NULL,
  service_id UUID NOT NULL,
  service_type VARCHAR(20) NOT NULL CHECK (service_type IN ('makeup', 'videography', 'rentals')),
  availability_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 1 CHECK (capacity > 0),
  is_open BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT shared_service_availability_slots_date_fkey
    FOREIGN KEY (availability_date_id, service_id, service_type, availability_date)
    REFERENCES shared_service_availability_dates(id, service_id, service_type, availability_date) ON DELETE CASCADE,
  CONSTRAINT shared_service_availability_slots_time_order CHECK (end_time > start_time),
  CONSTRAINT shared_service_availability_slots_unique_start UNIQUE (availability_date_id, start_time),
  CONSTRAINT shared_service_availability_slots_id_scope_unique UNIQUE(id, service_id, service_type, availability_date)
);
CREATE INDEX idx_shared_service_availability_slots_open
  ON shared_service_availability_slots(service_type, service_id, availability_date, start_time) WHERE is_open = true;
CREATE TRIGGER shared_service_availability_slots_set_updated_at BEFORE UPDATE ON shared_service_availability_slots
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
