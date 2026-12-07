-- Distinguish ordinary rotation from family revocation. Existing revoked tokens
-- without a replacement are conservatively treated as administratively revoked.
ALTER TABLE refresh_tokens
  ADD COLUMN revoked_reason TEXT NULL,
  ADD COLUMN family_revoked_at TIMESTAMPTZ NULL;

UPDATE refresh_tokens
SET revoked_reason = CASE WHEN replaced_by IS NOT NULL THEN 'rotation' ELSE 'admin' END
WHERE revoked_at IS NOT NULL;

ALTER TABLE refresh_tokens
  ADD CONSTRAINT refresh_tokens_revoked_reason_check
  CHECK (revoked_reason IS NULL OR revoked_reason IN ('rotation', 'logout', 'password_change', 'replay', 'admin', 'expired'));

CREATE INDEX idx_refresh_tokens_family_revoked_at
  ON refresh_tokens (family_id, family_revoked_at)
  WHERE family_revoked_at IS NOT NULL;
