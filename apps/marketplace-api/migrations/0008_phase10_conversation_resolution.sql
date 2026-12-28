-- Phase 10: explicit conversation resolution attribution; no message content is stored here.
ALTER TABLE customer_conversations ADD COLUMN resolution_type TEXT
  CHECK (resolution_type IS NULL OR resolution_type IN ('ai','human','unresolved'));
ALTER TABLE customer_conversations ADD COLUMN resolved_at TEXT;
ALTER TABLE customer_conversations ADD COLUMN resolved_by TEXT;
CREATE INDEX IF NOT EXISTS idx_customer_conversations_resolution
  ON customer_conversations(tenant_id,resolution_type,resolved_at);
