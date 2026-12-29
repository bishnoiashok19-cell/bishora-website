-- Phase 11 item 4: tenant-scoped restaurant reservation slots and bookings.
-- This is a local workspace workflow only. It does not contact calendar, WhatsApp,
-- email, POS or external reservation providers and never implies a provider booking.
CREATE TABLE IF NOT EXISTS customer_restaurant_reservation_slots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 2 AND 120),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 100),
  assigned_staff_id TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','blocked','completed')),
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_restaurant_slots_tenant_time
  ON customer_restaurant_reservation_slots(tenant_id,status,starts_at,ends_at);

CREATE TABLE IF NOT EXISTS customer_restaurant_reservations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL REFERENCES customer_restaurant_reservation_slots(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  guest_name TEXT NOT NULL CHECK (length(guest_name) BETWEEN 2 AND 120),
  contact TEXT NOT NULL CHECK (length(contact) BETWEEN 5 AND 160),
  party_size INTEGER NOT NULL CHECK (party_size BETWEEN 1 AND 20),
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 160),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','rejected','cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_restaurant_reservations_tenant_slot
  ON customer_restaurant_reservations(tenant_id,slot_id,status);
CREATE INDEX IF NOT EXISTS idx_restaurant_reservations_tenant_created
  ON customer_restaurant_reservations(tenant_id,created_at DESC);
