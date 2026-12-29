-- Phase 11: tenant-specific agent activation. Absence of a row means disabled.
CREATE TABLE IF NOT EXISTS agent_tenant_agent_access (
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (tenant_id, agent_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_tenant_agent_access_enabled
  ON agent_tenant_agent_access(tenant_id, enabled, agent_id);
