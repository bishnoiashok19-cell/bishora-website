-- Explicit channel consent and idempotent provider webhook event ledger.
CREATE TABLE clinic_channel_consents (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipient_hash TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('email','whatsapp')),
  transactional_allowed INTEGER NOT NULL DEFAULT 0 CHECK(transactional_allowed IN (0,1)),
  marketing_allowed INTEGER NOT NULL DEFAULT 0 CHECK(marketing_allowed IN (0,1)),
  captured_at TEXT,
  source TEXT CHECK(source IN ('web_form','provider_opt_in','staff_record')),
  revoked_at TEXT,
  PRIMARY KEY(tenant_id,recipient_hash,channel)
);
CREATE TABLE clinic_provider_webhook_events (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK(channel IN ('email','whatsapp')),
  provider_event_hash TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(channel,provider_event_hash)
);
CREATE INDEX idx_clinic_provider_events_received ON clinic_provider_webhook_events(received_at);
