CREATE TABLE studio_notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES studio_bookings(id) ON DELETE CASCADE,
  notification_type VARCHAR(50) NOT NULL,
  recipient_email VARCHAR(320) NOT NULL,
  idempotency_key VARCHAR(255) NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'retrying', 'sent', 'failed')),
  provider_reference VARCHAR(255),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  locked_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_studio_notification_outbox_pending
  ON studio_notification_outbox (next_attempt_at, created_at)
  WHERE status IN ('pending', 'retrying', 'sending');
CREATE TRIGGER studio_notification_outbox_set_updated_at BEFORE UPDATE ON studio_notification_outbox
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE studio_google_calendar_credentials (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton = true),
  account_email VARCHAR(320) NOT NULL,
  encrypted_refresh_token TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER studio_google_calendar_credentials_set_updated_at BEFORE UPDATE ON studio_google_calendar_credentials
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE studio_google_calendar_oauth_states (
  state_hash CHAR(64) PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_studio_google_calendar_oauth_states_expiry
  ON studio_google_calendar_oauth_states (expires_at);

CREATE TABLE studio_booking_calendar_sync (
  booking_id UUID PRIMARY KEY REFERENCES studio_bookings(id) ON DELETE CASCADE,
  calendar_id VARCHAR(512) NOT NULL DEFAULT 'alevastudiosbykamdi@gmail.com',
  event_id VARCHAR(256) NOT NULL UNIQUE,
  operation VARCHAR(20) NOT NULL DEFAULT 'create'
    CHECK (operation IN ('create', 'update', 'cancel')),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'syncing', 'synced', 'retrying', 'failed', 'cancelled')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  last_synced_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_studio_booking_calendar_sync_pending
  ON studio_booking_calendar_sync (next_attempt_at, updated_at)
  WHERE status IN ('pending', 'retrying', 'syncing');
CREATE TRIGGER studio_booking_calendar_sync_set_updated_at BEFORE UPDATE ON studio_booking_calendar_sync
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
