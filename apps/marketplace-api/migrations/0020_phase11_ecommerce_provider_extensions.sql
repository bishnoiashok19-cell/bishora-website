-- Phase 11: additional e-commerce provider credentials and verified webhook inbox.
-- Source migration only. Apply during the approved consolidated verification window.
CREATE TABLE IF NOT EXISTS customer_woocommerce_store_connections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES customer_tenants(id) ON DELETE CASCADE,
  store_url TEXT NOT NULL CHECK(length(store_url) BETWEEN 12 AND 500),
  encrypted_consumer_key TEXT NOT NULL,
  encrypted_consumer_secret TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected' CHECK(status IN ('connected','needs_reauth','disconnected')),
  connected_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_woocommerce_tenant_status
  ON customer_woocommerce_store_connections(tenant_id,status);

CREATE TABLE IF NOT EXISTS customer_ecommerce_webhook_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('shopify','woocommerce')),
  external_event_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(length(payload_json)<=30000),
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  processed_at TEXT,
  processing_status TEXT NOT NULL DEFAULT 'received' CHECK(processing_status IN ('received','processed','ignored','failed')),
  UNIQUE(provider,external_event_id)
);
CREATE INDEX IF NOT EXISTS idx_ecommerce_webhooks_pending
  ON customer_ecommerce_webhook_events(processing_status,received_at);

CREATE TABLE IF NOT EXISTS customer_woocommerce_action_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK(action IN ('order_cancel')),
  external_order_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 160),
  status TEXT NOT NULL CHECK(status IN ('started','succeeded','failed')),
  result_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,idempotency_key)
);
