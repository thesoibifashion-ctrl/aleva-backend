ALTER TABLE settings
  DROP CONSTRAINT IF EXISTS settings_group_name_check;
ALTER TABLE settings
  ADD CONSTRAINT settings_group_name_check
    CHECK (group_name IN ('general', 'hero', 'footer', 'social', 'contact', 'notifications', 'payment', 'studio', 'bookkeeping'));

INSERT INTO settings (key, value, group_name, label, description, is_public) VALUES
  ('bookkeeping_start_date', CURRENT_DATE::text, 'bookkeeping', 'Bookkeeping Start Date', 'First date included in bookkeeping reports', false),
  ('bookkeeping_refund_percentage', '20', 'bookkeeping', 'Default Refund Percentage', 'Default refund calculation percentage applied to total booking value', false)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE studio_booking_payments
  ADD COLUMN IF NOT EXISTS paystack_fee_amount NUMERIC(12, 2) NULL CHECK (paystack_fee_amount IS NULL OR paystack_fee_amount >= 0);
ALTER TABLE service_booking_payments
  ADD COLUMN IF NOT EXISTS paystack_fee_amount NUMERIC(12, 2) NULL CHECK (paystack_fee_amount IS NULL OR paystack_fee_amount >= 0);

CREATE TABLE bookkeeping_expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER bookkeeping_expense_categories_set_updated_at BEFORE UPDATE ON bookkeeping_expense_categories
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
INSERT INTO bookkeeping_expense_categories(name) VALUES
  ('Rent'), ('Electricity and utilities'), ('Internet and subscriptions'), ('Photography equipment'),
  ('Equipment maintenance'), ('Camera accessories'), ('Props and decorations'), ('Makeup supplies'),
  ('Salaries'), ('Freelancers and contractors'), ('Transport'), ('Marketing and advertising'),
  ('Website and software'), ('Office supplies'), ('Repairs'), ('Business meals'), ('Miscellaneous')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE bookkeeping_vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  contact_person VARCHAR(255) NULL,
  phone VARCHAR(50) NULL,
  email VARCHAR(255) NULL,
  address TEXT NULL,
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_vendors_active_name_idx ON bookkeeping_vendors(is_active, name);
CREATE TRIGGER bookkeeping_vendors_set_updated_at BEFORE UPDATE ON bookkeeping_vendors
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE bookkeeping_financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  account_type VARCHAR(30) NOT NULL CHECK (account_type IN ('bank', 'cash', 'paystack', 'other')),
  currency VARCHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency = upper(currency)),
  system_key VARCHAR(50) NULL UNIQUE,
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_accounts_active_name_idx ON bookkeeping_financial_accounts(is_active, name);
CREATE TRIGGER bookkeeping_financial_accounts_set_updated_at BEFORE UPDATE ON bookkeeping_financial_accounts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
INSERT INTO bookkeeping_financial_accounts(name, account_type, system_key, created_by)
SELECT defaults.name, defaults.account_type, defaults.system_key, NULL
FROM (VALUES ('Paystack clearing', 'paystack', 'paystack_clearing'),
             ('Bank transfer clearing', 'bank', 'bank_transfer_clearing')) AS defaults(name, account_type, system_key)
ON CONFLICT (system_key) DO NOTHING;

CREATE TABLE bookkeeping_manual_income (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name VARCHAR(255) NOT NULL,
  customer_email VARCHAR(255) NULL,
  customer_phone VARCHAR(50) NULL,
  service_category VARCHAR(30) NOT NULL CHECK (service_category IN ('photography', 'makeup', 'videography', 'rentals', 'other_income')),
  description TEXT NOT NULL,
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount > 0),
  income_date DATE NOT NULL,
  notes TEXT NULL,
  idempotency_key VARCHAR(120) NULL UNIQUE,
  recorded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_manual_income_date_idx ON bookkeeping_manual_income(income_date DESC);
CREATE TRIGGER bookkeeping_manual_income_set_updated_at BEFORE UPDATE ON bookkeeping_manual_income
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE bookkeeping_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES bookkeeping_expense_categories(id) ON DELETE RESTRICT,
  description TEXT NOT NULL,
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount > 0),
  expense_date DATE NOT NULL,
  vendor_id UUID NULL REFERENCES bookkeeping_vendors(id) ON DELETE RESTRICT,
  service_category VARCHAR(30) NULL CHECK (service_category IS NULL OR service_category IN ('photography', 'makeup', 'videography', 'rentals', 'other')),
  notes TEXT NULL,
  receipt_url TEXT NULL,
  recurring_bill_id UUID NULL,
  recurring_due_date DATE NULL,
  idempotency_key VARCHAR(120) NULL UNIQUE,
  recorded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(recurring_bill_id, recurring_due_date)
);
CREATE INDEX bookkeeping_expenses_date_idx ON bookkeeping_expenses(expense_date DESC);
CREATE INDEX bookkeeping_expenses_category_date_idx ON bookkeeping_expenses(category_id, expense_date DESC);
CREATE TRIGGER bookkeeping_expenses_set_updated_at BEFORE UPDATE ON bookkeeping_expenses
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE bookkeeping_recurring_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  category_id UUID NOT NULL REFERENCES bookkeeping_expense_categories(id) ON DELETE RESTRICT,
  vendor_id UUID NULL REFERENCES bookkeeping_vendors(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  frequency VARCHAR(20) NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'quarterly', 'yearly')),
  next_due_date DATE NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NULL CHECK (end_date IS NULL OR end_date >= start_date),
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_recurring_bills_due_idx ON bookkeeping_recurring_bills(is_active, next_due_date);
CREATE TRIGGER bookkeeping_recurring_bills_set_updated_at BEFORE UPDATE ON bookkeeping_recurring_bills
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE bookkeeping_expenses ADD CONSTRAINT bookkeeping_expenses_recurring_bill_fk
  FOREIGN KEY (recurring_bill_id) REFERENCES bookkeeping_recurring_bills(id) ON DELETE RESTRICT;

CREATE TABLE bookkeeping_manual_income_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  income_id UUID NOT NULL REFERENCES bookkeeping_manual_income(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  paid_on DATE NOT NULL,
  payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'paystack', 'card', 'other')),
  financial_account_id UUID NOT NULL REFERENCES bookkeeping_financial_accounts(id) ON DELETE RESTRICT,
  reference VARCHAR(255) NULL,
  idempotency_key VARCHAR(120) NOT NULL UNIQUE,
  recorded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_manual_income_payments_income_date_idx ON bookkeeping_manual_income_payments(income_id, paid_on DESC);

CREATE TABLE bookkeeping_expense_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id UUID NOT NULL REFERENCES bookkeeping_expenses(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  paid_on DATE NOT NULL,
  payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'paystack', 'card', 'other')),
  financial_account_id UUID NOT NULL REFERENCES bookkeeping_financial_accounts(id) ON DELETE RESTRICT,
  reference VARCHAR(255) NULL,
  proof_url TEXT NULL,
  idempotency_key VARCHAR(120) NOT NULL UNIQUE,
  recorded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_expense_payments_expense_date_idx ON bookkeeping_expense_payments(expense_id, paid_on DESC);

CREATE TABLE bookkeeping_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_type VARCHAR(20) NOT NULL CHECK (booking_type IN ('studio', 'shared_service')),
  booking_id UUID NOT NULL,
  source_payment_id UUID NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  policy_percentage NUMERIC(5, 2) NULL CHECK (policy_percentage IS NULL OR (policy_percentage >= 0 AND policy_percentage <= 100)),
  calculated_amount NUMERIC(12, 2) NULL CHECK (calculated_amount IS NULL OR calculated_amount >= 0),
  exceeds_received BOOLEAN NOT NULL DEFAULT false,
  reason TEXT NOT NULL,
  decision_note TEXT NULL,
  refund_date DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'paid')),
  payment_method VARCHAR(30) NULL CHECK (payment_method IS NULL OR payment_method IN ('cash', 'bank_transfer', 'paystack', 'card', 'other')),
  financial_account_id UUID NULL REFERENCES bookkeeping_financial_accounts(id) ON DELETE RESTRICT,
  proof_url TEXT NULL,
  idempotency_key VARCHAR(120) NOT NULL UNIQUE,
  recorded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  reviewed_by UUID NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_refunds_booking_idx ON bookkeeping_refunds(booking_type, booking_id, created_at DESC);
CREATE INDEX bookkeeping_refunds_status_date_idx ON bookkeeping_refunds(status, refund_date DESC);
CREATE TRIGGER bookkeeping_refunds_set_updated_at BEFORE UPDATE ON bookkeeping_refunds
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE bookkeeping_refund_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_id UUID NOT NULL REFERENCES bookkeeping_refunds(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  paid_on DATE NOT NULL,
  payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'paystack', 'card', 'other')),
  financial_account_id UUID NOT NULL REFERENCES bookkeeping_financial_accounts(id) ON DELETE RESTRICT,
  proof_url TEXT NULL,
  idempotency_key VARCHAR(120) NOT NULL UNIQUE,
  recorded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_refund_payments_refund_date_idx ON bookkeeping_refund_payments(refund_id, paid_on DESC);

CREATE TABLE bookkeeping_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_account_id UUID NOT NULL REFERENCES bookkeeping_financial_accounts(id) ON DELETE RESTRICT,
  to_account_id UUID NOT NULL REFERENCES bookkeeping_financial_accounts(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  transfer_date DATE NOT NULL,
  reference VARCHAR(255) NULL,
  notes TEXT NULL,
  idempotency_key VARCHAR(120) NOT NULL UNIQUE,
  recorded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_account_id <> to_account_id)
);
CREATE INDEX bookkeeping_transfers_date_idx ON bookkeeping_transfers(transfer_date DESC);

CREATE TABLE bookkeeping_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  category_id UUID NOT NULL REFERENCES bookkeeping_expense_categories(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  period_type VARCHAR(20) NOT NULL CHECK (period_type IN ('monthly', 'yearly', 'custom')),
  notes TEXT NULL,
  created_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(category_id, start_date, end_date)
);
CREATE INDEX bookkeeping_budgets_period_idx ON bookkeeping_budgets(start_date, end_date, category_id);
CREATE TRIGGER bookkeeping_budgets_set_updated_at BEFORE UPDATE ON bookkeeping_budgets
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE bookkeeping_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id UUID NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bookkeeping_activity_created_idx ON bookkeeping_activity(created_at DESC);
CREATE INDEX bookkeeping_activity_entity_idx ON bookkeeping_activity(entity_type, entity_id, created_at DESC);
