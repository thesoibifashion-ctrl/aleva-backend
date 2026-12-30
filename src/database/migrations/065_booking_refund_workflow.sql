ALTER TABLE bookkeeping_refunds
  DROP CONSTRAINT IF EXISTS bookkeeping_refunds_status_check,
  ADD CONSTRAINT bookkeeping_refunds_status_check
    CHECK (status IN ('pending', 'approved', 'processing', 'failed', 'rejected', 'paid'));

ALTER TABLE bookkeeping_refund_payments
  ALTER COLUMN financial_account_id DROP NOT NULL,
  ALTER COLUMN paid_on DROP NOT NULL,
  ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'paid'
    CHECK (status IN ('pending', 'processing', 'failed', 'paid')),
  ADD COLUMN source_payment_id UUID NULL,
  ADD COLUMN provider_reference VARCHAR(64) NULL,
  ADD COLUMN provider_status VARCHAR(30) NULL,
  ADD COLUMN failure_reason TEXT NULL,
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE UNIQUE INDEX bookkeeping_refund_payments_provider_reference_idx
  ON bookkeeping_refund_payments(provider_reference) WHERE provider_reference IS NOT NULL;
CREATE INDEX bookkeeping_refund_payments_source_status_idx
  ON bookkeeping_refund_payments(source_payment_id, status) WHERE source_payment_id IS NOT NULL;
CREATE TRIGGER bookkeeping_refund_payments_set_updated_at BEFORE UPDATE ON bookkeeping_refund_payments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
