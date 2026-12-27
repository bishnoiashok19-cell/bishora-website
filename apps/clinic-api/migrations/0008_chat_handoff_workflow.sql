-- Explicit human handoff lifecycle for tenant-scoped website conversations.
ALTER TABLE clinic_chat_sessions ADD COLUMN handoff_status TEXT NOT NULL DEFAULT 'not_requested'
  CHECK (handoff_status IN ('not_requested','requested','claimed','resolved'));
ALTER TABLE clinic_chat_sessions ADD COLUMN assigned_staff_id TEXT;
ALTER TABLE clinic_chat_sessions ADD COLUMN claimed_at TEXT;
ALTER TABLE clinic_chat_sessions ADD COLUMN resolved_at TEXT;
ALTER TABLE clinic_chat_sessions ADD COLUMN handoff_reason TEXT;
CREATE INDEX idx_clinic_chat_handoff ON clinic_chat_sessions(tenant_id,handoff_status,assigned_staff_id,created_at DESC);
