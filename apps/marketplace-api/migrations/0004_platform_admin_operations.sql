PRAGMA foreign_keys = ON;

ALTER TABLE customer_tenants ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed'));
ALTER TABLE customer_tenants ADD COLUMN suspended_reason TEXT;

CREATE TABLE IF NOT EXISTS platform_agent_versions (
  agent_slug TEXT NOT NULL REFERENCES platform_agent_catalog(slug) ON DELETE CASCADE,
  version TEXT NOT NULL,
  release_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'released' CHECK(status IN ('draft','released','deprecated')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(agent_slug,version)
);
CREATE INDEX IF NOT EXISTS idx_agent_versions_created ON platform_agent_versions(agent_slug,created_at DESC);

CREATE TABLE IF NOT EXISTS platform_usage_budgets (
  tenant_id TEXT PRIMARY KEY REFERENCES customer_tenants(id) ON DELETE CASCADE,
  monthly_limit_minor INTEGER NOT NULL CHECK(monthly_limit_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
