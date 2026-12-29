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
  created_by TEXT REFERENCES customer_users(id),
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
  -- Public AI chat can create pending requests without a signed-in customer user.
  -- Staff approval and audit actor are recorded separately.
  created_by TEXT REFERENCES customer_users(id),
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

CREATE TABLE IF NOT EXISTS customer_local_business_public_chat_sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  agent_slug TEXT NOT NULL DEFAULT 'local-business-agent',
  token_hash TEXT NOT NULL UNIQUE,
  conversation_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','handed_off','closed')),
  message_count INTEGER NOT NULL DEFAULT 0 CHECK(message_count BETWEEN 0 AND 100),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_message_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_local_business_public_chat_tenant
  ON customer_local_business_public_chat_sessions(tenant_id,status,last_message_at DESC);

CREATE TABLE IF NOT EXISTS customer_local_business_public_chat_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES customer_local_business_public_chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
  encrypted_content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_local_business_public_chat_messages
  ON customer_local_business_public_chat_messages(tenant_id,session_id,created_at);

-- Database-level guard closes concurrent assigned-staff overlap races.
CREATE TRIGGER IF NOT EXISTS trg_local_service_slot_staff_overlap_insert
BEFORE INSERT ON customer_local_service_booking_slots
WHEN NEW.status='open'
 AND EXISTS(
   SELECT 1 FROM customer_local_service_booking_slots s
   WHERE s.tenant_id=NEW.tenant_id AND s.status='open'
     AND s.assigned_staff_id IS NEW.assigned_staff_id
     AND s.starts_at<NEW.ends_at AND s.ends_at>NEW.starts_at
 )
BEGIN
  SELECT RAISE(ABORT,'LOCAL_BOOKING_SLOT_OVERLAP');
END;

-- Reopening or rescheduling a blocked slot must not bypass the overlap guard.
CREATE TRIGGER IF NOT EXISTS trg_local_service_slot_staff_overlap_update
BEFORE UPDATE OF status,starts_at,ends_at,assigned_staff_id ON customer_local_service_booking_slots
WHEN NEW.status='open'
 AND EXISTS(
   SELECT 1 FROM customer_local_service_booking_slots s
   WHERE s.tenant_id=NEW.tenant_id AND s.id<>NEW.id AND s.status='open'
     AND s.assigned_staff_id IS NEW.assigned_staff_id
     AND s.starts_at<NEW.ends_at AND s.ends_at>NEW.starts_at
 )
BEGIN
  SELECT RAISE(ABORT,'LOCAL_BOOKING_SLOT_OVERLAP');
END;
