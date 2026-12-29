-- Phase 11 item 6: durable local-business notifications and calendar sync.
-- Provider delivery is disabled until tenant connections and owner-approved secrets exist.
CREATE TABLE IF NOT EXISTS customer_local_business_notification_outbox (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('local_business.booking.requested','local_business.booking.confirmed','local_business.booking.rejected','local_business.booking.cancelled')),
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
CREATE INDEX IF NOT EXISTS idx_local_business_notification_due
  ON customer_local_business_notification_outbox(status,next_attempt_at,created_at);

CREATE TABLE IF NOT EXISTS customer_local_business_calendar_sync_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  booking_id TEXT NOT NULL REFERENCES customer_local_service_bookings(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('confirmed','cancelled')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','sent','failed','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 12),
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,event_key)
);
CREATE INDEX IF NOT EXISTS idx_local_business_calendar_sync_due
  ON customer_local_business_calendar_sync_jobs(status,next_attempt_at,created_at);

CREATE TABLE IF NOT EXISTS customer_local_business_calendar_sync_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  booking_id TEXT NOT NULL REFERENCES customer_local_service_bookings(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('google_calendar','microsoft_calendar')),
  external_event_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,booking_id,provider)
);
CREATE INDEX IF NOT EXISTS idx_local_business_calendar_sync_events_tenant
  ON customer_local_business_calendar_sync_events(tenant_id,provider);
