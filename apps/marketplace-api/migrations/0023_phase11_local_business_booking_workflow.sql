-- Phase 11 item 6: tenant-scoped local-business service booking calendar.
-- Requests are stored as pending staff approval; no external calendar or customer notification is implied.
CREATE TABLE IF NOT EXISTS customer_local_service_booking_slots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  service_catalog_id TEXT,
  service_name TEXT NOT NULL CHECK(length(service_name) BETWEEN 2 AND 160),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  assigned_staff_id TEXT,
  capacity INTEGER NOT NULL DEFAULT 1 CHECK(capacity BETWEEN 1 AND 20),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','blocked','completed')),
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK(ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_local_service_slots_tenant_time
  ON customer_local_service_booking_slots(tenant_id,status,starts_at,ends_at);

CREATE TABLE IF NOT EXISTS customer_local_service_bookings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL REFERENCES customer_local_service_booking_slots(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  customer_name TEXT NOT NULL CHECK(length(customer_name) BETWEEN 2 AND 120),
  contact TEXT NOT NULL CHECK(length(contact) BETWEEN 5 AND 160),
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 160),
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','confirmed','rejected','cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_local_service_bookings_tenant_slot
  ON customer_local_service_bookings(tenant_id,slot_id,status);
CREATE INDEX IF NOT EXISTS idx_local_service_bookings_tenant_created
  ON customer_local_service_bookings(tenant_id,created_at DESC);
