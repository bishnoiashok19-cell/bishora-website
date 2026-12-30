-- Staff Handoff assignment, decisions and immutable activity history.
ALTER TABLE customer_agent_handoffs ADD COLUMN assigned_staff_id TEXT;
ALTER TABLE customer_agent_handoffs ADD COLUMN accepted_by TEXT;
ALTER TABLE customer_agent_handoffs ADD COLUMN decision TEXT NOT NULL DEFAULT 'pending'
  CHECK(decision IN ('pending','accepted','rejected'));
CREATE INDEX IF NOT EXISTS idx_customer_agent_handoffs_tenant_assignee
  ON customer_agent_handoffs(tenant_id, assigned_staff_id, status, created_at DESC);
CREATE TABLE IF NOT EXISTS customer_agent_handoff_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  handoff_id TEXT NOT NULL REFERENCES customer_agent_handoffs(id) ON DELETE CASCADE,
  actor_user_id TEXT,
  action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 40),
  details TEXT NOT NULL DEFAULT '' CHECK(length(details) <= 500),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_agent_handoff_events_tenant_handoff
  ON customer_agent_handoff_events(tenant_id, handoff_id, created_at ASC);
