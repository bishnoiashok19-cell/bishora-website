-- Phase 11: allow a staff-approved reschedule to notify the customer and business.
-- Existing queued/sent/blocked notification records are preserved.
CREATE TABLE customer_local_business_notification_outbox_v2 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN (
    'local_business.booking.requested',
    'local_business.booking.confirmed',
    'local_business.booking.rejected',
    'local_business.booking.cancelled',
    'local_business.booking.rescheduled'
  )),
  channel TEXT NOT NULL CHECK(channel IN ('email','whatsapp')),
  recipient TEXT NOT NULL CHECK(length(recipient) BETWEEN 5 AND 180),
  payload_json TEXT NOT NULL CHECK(length(payload_json) <= 4000),
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','sent','failed','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 20),
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,event_key,channel)
);
INSERT INTO customer_local_business_notification_outbox_v2
  (id,tenant_id,event_key,event_type,channel,recipient,payload_json,status,attempts,next_attempt_at,last_error_code,created_at,updated_at)
SELECT id,tenant_id,event_key,event_type,channel,recipient,payload_json,status,attempts,next_attempt_at,last_error_code,created_at,updated_at
FROM customer_local_business_notification_outbox;
DROP TABLE customer_local_business_notification_outbox;
ALTER TABLE customer_local_business_notification_outbox_v2 RENAME TO customer_local_business_notification_outbox;
CREATE INDEX IF NOT EXISTS idx_local_business_notification_due
  ON customer_local_business_notification_outbox(status,next_attempt_at,created_at);
