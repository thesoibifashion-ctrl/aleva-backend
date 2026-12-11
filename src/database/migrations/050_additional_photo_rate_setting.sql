INSERT INTO settings (key, value, group_name, label, description, is_public)
VALUES ('additionalPhotoRate', '3000', 'payment', 'Additional Photo Rate',
  'Price charged per additional selected Studio photo', false)
ON CONFLICT (key) DO NOTHING;
