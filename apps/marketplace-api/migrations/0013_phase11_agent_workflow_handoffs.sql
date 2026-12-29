-- Phase 11: idempotent request intake and durable handoff records.
-- Existing request rows are retained; the nullable key allows legacy rows.
ALTER TABLE customer_vertical_requests ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_vertical_requests_tenant_idempotency
  ON customer_vertical_requests(tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_vertical_requests_tenant_id
  ON customer_vertical_requests(tenant_id, id);

CREATE TABLE IF NOT EXISTS customer_agent_handoffs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','resolved','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id, request_id),
  FOREIGN KEY(tenant_id, request_id) REFERENCES customer_vertical_requests(tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_customer_agent_handoffs_tenant_status
  ON customer_agent_handoffs(tenant_id, status, created_at DESC);
