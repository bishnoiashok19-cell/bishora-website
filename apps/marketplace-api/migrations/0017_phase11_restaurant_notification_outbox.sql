-- Phase 11 item 4: durable notification outbox for restaurant reservation events.
-- Rows are queued only; delivery requires separately configured provider credentials and worker verification.
CREATE TABLE IF NOT EXISTS customer_notification_outbox (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('restaurant.reservation.requested','restaurant.reservation.confirmed','restaurant.reservation.rejected','restaurant.reservation.cancelled')),
  channel TEXT NOT NULL CHECK (channel IN ('email','whatsapp')),
  recipient TEXT NOT NULL CHECK (length(recipient) BETWEEN 5 AND 180),
  payload_json TEXT NOT NULL CHECK (length(payload_json) <= 4000),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','sent','failed','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 20),
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id,event_key,channel)
);
CREATE INDEX IF NOT EXISTS idx_customer_notification_outbox_due
  ON customer_notification_outbox(status,next_attempt_at,created_at);
CREATE INDEX IF NOT EXISTS idx_customer_notification_outbox_tenant
  ON customer_notification_outbox(tenant_id,created_at DESC);
