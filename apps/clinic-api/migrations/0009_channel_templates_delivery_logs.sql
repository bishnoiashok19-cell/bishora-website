-- Tenant-owned channel templates and redacted outbound delivery ledger.
CREATE TABLE clinic_message_templates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('web_widget','whatsapp','email')),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 100),
  locale TEXT NOT NULL DEFAULT 'en',
  purpose TEXT NOT NULL CHECK (purpose IN ('transactional','marketing','support')),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  provider_template_id TEXT,
  approved INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by_staff_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id,channel,name),
  UNIQUE (tenant_id,id)
);
CREATE INDEX idx_clinic_message_templates_tenant ON clinic_message_templates(tenant_id,channel,active);
CREATE TABLE clinic_message_delivery_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('web_widget','whatsapp','email')),
  purpose TEXT NOT NULL CHECK (purpose IN ('transactional','marketing','support')),
  status TEXT NOT NULL CHECK (status IN ('queued','sending','sent','delivered','read','failed','undeliverable')),
  provider_message_id TEXT,
  idempotency_key TEXT NOT NULL,
  failure_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id,idempotency_key),
  FOREIGN KEY (tenant_id,template_id) REFERENCES clinic_message_templates(tenant_id,id)
);
CREATE INDEX idx_clinic_delivery_logs_tenant ON clinic_message_delivery_logs(tenant_id,created_at DESC,status);
