-- Phase 11 item 3: tenant-scoped real-estate viewing planner.
-- Requests reserve capacity pending staff review; no external calendar is implied.
CREATE TABLE IF NOT EXISTS customer_real_estate_viewing_slots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  property_catalog_id TEXT,
  property_name TEXT NOT NULL CHECK (length(property_name) BETWEEN 2 AND 160),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  assigned_staff_id TEXT,
  capacity INTEGER NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 10),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','blocked','completed')),
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_real_estate_viewing_slots_tenant_time
  ON customer_real_estate_viewing_slots(tenant_id,status,starts_at,ends_at);

CREATE TABLE IF NOT EXISTS customer_real_estate_viewings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL REFERENCES customer_real_estate_viewing_slots(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  requester_name TEXT NOT NULL CHECK (length(requester_name) BETWEEN 2 AND 120),
  contact TEXT NOT NULL CHECK (length(contact) BETWEEN 5 AND 160),
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 160),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_real_estate_viewings_tenant_slot
  ON customer_real_estate_viewings(tenant_id,slot_id,status);
