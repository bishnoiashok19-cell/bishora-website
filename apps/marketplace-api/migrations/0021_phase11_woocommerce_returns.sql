-- Store a dedicated per-tenant WooCommerce webhook signing secret, encrypted at rest.
ALTER TABLE customer_woocommerce_store_connections ADD COLUMN encrypted_webhook_secret TEXT;

-- Phase 11: WooCommerce return review and refund workflow.
-- Apply only during the authorised consolidated migration window.
CREATE TABLE IF NOT EXISTS customer_woocommerce_return_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL,
  order_number TEXT NOT NULL,
  customer_email_hash TEXT NOT NULL,
  items_json TEXT NOT NULL CHECK(length(items_json)<=12000),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 80),
  customer_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected','refunded')),
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 160),
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  reviewed_by TEXT,
  reviewed_at TEXT,
  refund_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_woo_returns_tenant_status
  ON customer_woocommerce_return_requests(tenant_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_woo_returns_order
  ON customer_woocommerce_return_requests(tenant_id,order_id,created_at DESC);

CREATE TABLE IF NOT EXISTS customer_woocommerce_refund_actions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  return_id TEXT NOT NULL REFERENCES customer_woocommerce_return_requests(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 160),
  status TEXT NOT NULL CHECK(status IN ('started','succeeded','failed')),
  refund_id TEXT,
  result_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_woo_refund_actions_tenant_return
  ON customer_woocommerce_refund_actions(tenant_id,return_id,created_at DESC);
