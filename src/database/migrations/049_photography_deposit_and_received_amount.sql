INSERT INTO settings (key, value, group_name, label, description, is_public)
VALUES ('photography_deposit_percentage', '20', 'payment', 'Photography Deposit Percentage',
  'Percentage of the photography booking price required as the initial deposit', true)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE studio_booking_payments
  ADD COLUMN IF NOT EXISTS actual_amount NUMERIC(12, 2) NULL CHECK (actual_amount IS NULL OR actual_amount > 0);
