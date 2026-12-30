ALTER TABLE bookkeeping_refunds
  DROP CONSTRAINT IF EXISTS bookkeeping_refunds_amount_check,
  ADD CONSTRAINT bookkeeping_refunds_amount_check CHECK (amount >= 0);
