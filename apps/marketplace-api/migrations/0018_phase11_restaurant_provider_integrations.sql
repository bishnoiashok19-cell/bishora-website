-- Phase 11 item 4: tenant-scoped provider connections and durable calendar sync jobs.
CREATE TABLE IF NOT EXISTS customer_provider_connections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('google_calendar','microsoft_calendar','whatsapp')),
  encrypted_access_token TEXT,
  encrypted_refresh_token TEXT,
  account_id TEXT,
  scopes TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'connected' CHECK(status IN ('connected','revoked','needs_reauth')),
  connected_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,provider)
);
CREATE INDEX IF NOT EXISTS idx_customer_provider_connections_tenant
  ON customer_provider_connections(tenant_id,status,provider);

CREATE TABLE IF NOT EXISTS customer_provider_oauth_states (
  state_hash TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES customer_users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('google_calendar','microsoft_calendar')),
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_provider_oauth_expiry
  ON customer_provider_oauth_states(expires_at,consumed_at);

CREATE TABLE IF NOT EXISTS customer_calendar_sync_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  reservation_id TEXT NOT NULL REFERENCES customer_restaurant_reservations(id) ON DELETE CASCADE,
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
CREATE INDEX IF NOT EXISTS idx_customer_calendar_sync_due
  ON customer_calendar_sync_jobs(status,next_attempt_at,created_at);

CREATE TABLE IF NOT EXISTS customer_calendar_sync_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  reservation_id TEXT NOT NULL REFERENCES customer_restaurant_reservations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('google_calendar','microsoft_calendar')),
  external_event_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,reservation_id,provider)
);
CREATE INDEX IF NOT EXISTS idx_customer_calendar_sync_events_tenant
  ON customer_calendar_sync_events(tenant_id,provider);
