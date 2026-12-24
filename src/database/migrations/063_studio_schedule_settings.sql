ALTER TABLE settings
  DROP CONSTRAINT IF EXISTS settings_group_name_check;

ALTER TABLE settings
  ADD CONSTRAINT settings_group_name_check
    CHECK (group_name IN ('general', 'hero', 'footer', 'social', 'contact', 'notifications', 'payment', 'studio'));

INSERT INTO settings (key, value_json, group_name, label, description, is_public)
VALUES ('studio_operating_hours', '{
  "monday": {"isOpen": true, "openingTime": "09:00", "closingTime": "19:00"},
  "tuesday": {"isOpen": true, "openingTime": "09:00", "closingTime": "19:00"},
  "wednesday": {"isOpen": true, "openingTime": "09:00", "closingTime": "19:00"},
  "thursday": {"isOpen": true, "openingTime": "09:00", "closingTime": "19:00"},
  "friday": {"isOpen": true, "openingTime": "09:00", "closingTime": "19:00"},
  "saturday": {"isOpen": true, "openingTime": "09:00", "closingTime": "19:00"},
  "sunday": {"isOpen": true, "openingTime": "13:00", "closingTime": "19:00"}
}'::jsonb, 'studio', 'Studio Operating Hours', 'Weekly Studio operating schedule', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value, group_name, label, description, is_public)
VALUES ('studio_hourly_capacity', '4', 'studio', 'Studio Hourly Capacity', 'Maximum overlapping Studio bookings per hour', false)
ON CONFLICT (key) DO NOTHING;
