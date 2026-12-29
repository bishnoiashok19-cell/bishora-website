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
  encrypted_customer_email TEXT NOT NULL,
  encrypted_customer_phone TEXT,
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

CREATE TABLE IF NOT EXISTS customer_ecommerce_notification_outbox (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  return_id TEXT REFERENCES customer_ecommerce_return_requests(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('ecommerce.order.cancelled','ecommerce.return.requested','ecommerce.return.approved','ecommerce.return.rejected','ecommerce.return.submitted','ecommerce.return.refunded')),
  channel TEXT NOT NULL CHECK(channel IN ('email','whatsapp')),
  encrypted_recipient TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(length(payload_json)<=3000),
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','sent','failed','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 12),
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,event_key,channel)
);
CREATE INDEX IF NOT EXISTS idx_ecommerce_notifications_due
  ON customer_ecommerce_notification_outbox(status,next_attempt_at,created_at);
