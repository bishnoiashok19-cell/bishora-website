PRAGMA foreign_keys = ON;

-- Atomic monthly message reservations shared by trusted agent-runtime callers.
CREATE TABLE IF NOT EXISTS billing_message_usage (
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  period_start TEXT NOT NULL,
  used_messages INTEGER NOT NULL DEFAULT 0 CHECK(used_messages >= 0),
  reserved_messages INTEGER NOT NULL DEFAULT 0 CHECK(reserved_messages >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(tenant_id, period_start)
);

CREATE TABLE IF NOT EXISTS billing_message_reservations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  period_start TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','reserved','committed','released','denied')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id, request_key),
  FOREIGN KEY(tenant_id, period_start) REFERENCES billing_message_usage(tenant_id, period_start) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_billing_message_reservations_tenant
ON billing_message_reservations(tenant_id, period_start, status);
