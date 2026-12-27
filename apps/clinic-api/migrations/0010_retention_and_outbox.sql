-- Retention policy and provider-neutral outbound delivery queue.
ALTER TABLE tenants ADD COLUMN chat_retention_days INTEGER NOT NULL DEFAULT 30
  CHECK (chat_retention_days BETWEEN 1 AND 365);
CREATE TABLE clinic_message_outbox (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email','whatsapp')),
  purpose TEXT NOT NULL CHECK (purpose IN ('transactional','marketing','support')),
  recipient_ref TEXT NOT NULL,
  template_id TEXT,
  payload_json TEXT NOT NULL CHECK (length(payload_json) <= 8000),
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','delivered','failed','dead_letter','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_error_code TEXT,
  provider_message_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id,idempotency_key),
  FOREIGN KEY (tenant_id,template_id) REFERENCES clinic_message_templates(tenant_id,id)
);
CREATE INDEX idx_clinic_outbox_due ON clinic_message_outbox(status,next_attempt_at,created_at);
CREATE INDEX idx_clinic_outbox_tenant ON clinic_message_outbox(tenant_id,created_at DESC);
