PRAGMA foreign_keys = ON;

-- Tenant-owned, versioned custom-agent drafts. Drafts are never executable or
-- publishable directly; platform review and a separate activation workflow are required.
CREATE TABLE IF NOT EXISTS customer_agent_drafts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','review_requested','rejected','approved')),
  business_name TEXT NOT NULL,
  business_goal TEXT NOT NULL,
  draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,id)
);

CREATE INDEX IF NOT EXISTS idx_customer_agent_drafts_tenant
  ON customer_agent_drafts(tenant_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS customer_agent_draft_audit (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  draft_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('created','updated','review_requested')),
  version INTEGER NOT NULL CHECK(version >= 1),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY(tenant_id,draft_id) REFERENCES customer_agent_drafts(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_customer_agent_draft_audit_tenant
  ON customer_agent_draft_audit(tenant_id,draft_id,created_at DESC);
