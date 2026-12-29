-- Phase 11: e-commerce event projections, public AI chat sessions and provider adapter connections.
-- Source migration only. Apply after owner-authorised consolidated verification.
CREATE TABLE IF NOT EXISTS customer_ecommerce_order_snapshots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('shopify','woocommerce','magento','bigcommerce','custom')),
  external_order_id TEXT NOT NULL,
  order_number TEXT NOT NULL,
  status TEXT NOT NULL,
  financial_status TEXT,
  fulfillment_status TEXT,
  estimated_delivery_at TEXT,
  tracking_json TEXT NOT NULL DEFAULT '[]',
  encrypted_customer_email TEXT,
  encrypted_customer_phone TEXT,
  last_event_id TEXT NOT NULL,
  provider_updated_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,provider,external_order_id)
);
CREATE INDEX IF NOT EXISTS idx_ecommerce_order_snapshot_tenant
  ON customer_ecommerce_order_snapshots(tenant_id,provider,updated_at DESC);

CREATE TABLE IF NOT EXISTS customer_ecommerce_public_chat_sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  agent_slug TEXT NOT NULL DEFAULT 'ecommerce-support-agent',
  token_hash TEXT NOT NULL UNIQUE,
  conversation_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','handed_off','closed')),
  message_count INTEGER NOT NULL DEFAULT 0 CHECK(message_count BETWEEN 0 AND 100),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_message_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_ecommerce_public_chat_tenant
  ON customer_ecommerce_public_chat_sessions(tenant_id,status,last_message_at DESC);

CREATE TABLE IF NOT EXISTS customer_ecommerce_public_chat_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES customer_ecommerce_public_chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
  encrypted_content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_ecommerce_public_chat_messages
  ON customer_ecommerce_public_chat_messages(tenant_id,session_id,created_at);

CREATE TABLE IF NOT EXISTS customer_ecommerce_adapter_connections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('magento','bigcommerce','custom')),
  base_url TEXT NOT NULL,
  encrypted_credentials TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected' CHECK(status IN ('connected','needs_reauth','disconnected')),
  connected_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,provider)
);

ALTER TABLE customer_ecommerce_webhook_events ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customer_ecommerce_webhook_events ADD COLUMN last_error_code TEXT;
