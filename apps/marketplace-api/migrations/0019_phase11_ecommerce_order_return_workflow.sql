-- Phase 11 item 5: tenant-scoped Shopify connection and order/return workflow.
-- Source migration only. Apply only during the authorised local verification window.
CREATE TABLE IF NOT EXISTS customer_ecommerce_store_connections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'shopify' CHECK(provider='shopify'),
  shop_domain TEXT NOT NULL CHECK(length(shop_domain) BETWEEN 8 AND 255),
  encrypted_admin_token TEXT NOT NULL,
  api_version TEXT NOT NULL DEFAULT '2025-10',
  scopes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'connected' CHECK(status IN ('connected','needs_reauth','disconnected')),
  connected_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,provider)
);
CREATE INDEX IF NOT EXISTS idx_ecommerce_store_tenant_status
  ON customer_ecommerce_store_connections(tenant_id,status);

CREATE TABLE IF NOT EXISTS customer_ecommerce_return_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  order_gid TEXT NOT NULL,
  order_name TEXT NOT NULL,
  customer_email_hash TEXT NOT NULL,
  customer_email_masked TEXT NOT NULL,
  line_items_json TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 80),
  customer_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected','submitted_to_store','refunded','closed')),
  external_return_gid TEXT,
  external_refund_gid TEXT,
  refund_amount TEXT,
  refund_currency TEXT,
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 160),
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_ecommerce_returns_tenant_status
  ON customer_ecommerce_return_requests(tenant_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecommerce_returns_order
  ON customer_ecommerce_return_requests(tenant_id,order_gid,created_at DESC);

CREATE TABLE IF NOT EXISTS customer_ecommerce_action_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK(action IN ('order_cancel','return_submit','refund_create')),
  order_gid TEXT NOT NULL,
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 160),
  status TEXT NOT NULL CHECK(status IN ('started','succeeded','failed')),
  result_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_ecommerce_actions_tenant_order
  ON customer_ecommerce_action_log(tenant_id,order_gid,created_at DESC);
