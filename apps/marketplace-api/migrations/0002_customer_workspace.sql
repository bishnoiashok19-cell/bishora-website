PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customer_tenants (
  id TEXT PRIMARY KEY,
  business_name TEXT NOT NULL,
  business_type TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  locale TEXT NOT NULL DEFAULT 'en-IN',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS customer_users (
  id TEXT PRIMARY KEY,
  firebase_uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS customer_memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES customer_users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('business_owner','workspace_admin','manager','staff','viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','suspended','revoked')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_customer_memberships_user ON customer_memberships(user_id,status);

CREATE TABLE IF NOT EXISTS customer_purchased_agents (
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  agent_slug TEXT NOT NULL,
  agent_version TEXT NOT NULL DEFAULT '1',
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_setup' CHECK (status IN ('active','paused','pending_setup','suspended')),
  assigned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(tenant_id,agent_slug)
);

CREATE TABLE IF NOT EXISTS customer_agent_configs (
  tenant_id TEXT NOT NULL,
  agent_slug TEXT NOT NULL,
  enabled_capabilities_json TEXT NOT NULL DEFAULT '[]',
  enabled_tool_ids_json TEXT NOT NULL DEFAULT '[]',
  knowledge_collection_ids_json TEXT NOT NULL DEFAULT '[]',
  human_handoff_enabled INTEGER NOT NULL DEFAULT 1 CHECK (human_handoff_enabled IN (0,1)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(tenant_id,agent_slug),
  FOREIGN KEY(tenant_id,agent_slug) REFERENCES customer_purchased_agents(tenant_id,agent_slug) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS customer_knowledge_documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  collection_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  media_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','ready','failed','deleted')),
  uploaded_by TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_knowledge_tenant ON customer_knowledge_documents(tenant_id,status,uploaded_at);

CREATE TABLE IF NOT EXISTS customer_conversations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  agent_slug TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('web','whatsapp','api')),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','handed_off','closed')),
  participant_label TEXT,
  started_at TEXT NOT NULL,
  last_message_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_conversations_tenant ON customer_conversations(tenant_id,last_message_at DESC);

CREATE TABLE IF NOT EXISTS customer_usage_ledger (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  agent_slug TEXT NOT NULL,
  provider TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_usage_period ON customer_usage_ledger(tenant_id,occurred_at);

CREATE TABLE IF NOT EXISTS customer_invitations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('workspace_admin','manager','staff','viewer')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_invites_tenant ON customer_invitations(tenant_id,created_at DESC);

CREATE TABLE IF NOT EXISTS customer_audit_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_audit_tenant ON customer_audit_events(tenant_id,created_at DESC);
