-- Clinic-scoped knowledge base. Plain text/Markdown content only in this initial ingestion path.
-- Embeddings and semantic retrieval are intentionally deferred until a provider is configured.
CREATE TABLE clinic_knowledge_documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'clinic_admin',
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','deleted')),
  created_by_staff_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  FOREIGN KEY (tenant_id, created_by_staff_id) REFERENCES clinic_staff(tenant_id, id)
);
CREATE INDEX idx_clinic_knowledge_documents ON clinic_knowledge_documents(tenant_id,status,created_at DESC);
CREATE TABLE clinic_knowledge_chunks (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  chunk_text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id, document_id, chunk_index),
  FOREIGN KEY (tenant_id, document_id) REFERENCES clinic_knowledge_documents(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_clinic_knowledge_chunks ON clinic_knowledge_chunks(tenant_id,document_id,chunk_index);
