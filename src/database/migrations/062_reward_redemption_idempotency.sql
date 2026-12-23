ALTER TABLE reward_redemption_requests
  ADD COLUMN operation_key VARCHAR(200),
  ADD COLUMN requested_amount NUMERIC(12,2) NULL,
  ADD COLUMN remaining_balance_after NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN outstanding_after NUMERIC(12,2) NOT NULL DEFAULT 0;

UPDATE reward_redemption_requests
SET operation_key = 'header:' || idempotency_key,
    requested_amount = amount;

ALTER TABLE reward_redemption_requests ALTER COLUMN operation_key SET NOT NULL;
CREATE UNIQUE INDEX reward_redemption_requests_operation_key_unique ON reward_redemption_requests(operation_key);
