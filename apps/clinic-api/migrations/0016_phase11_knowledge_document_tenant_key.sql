-- The knowledge chunk table references (tenant_id, id) on its parent.
-- SQLite requires that exact parent key to be unique for composite foreign keys.
-- Add the unique index as a forward-only migration; do not rewrite applied history.
CREATE UNIQUE INDEX IF NOT EXISTS idx_clinic_knowledge_documents_tenant_id_id
ON clinic_knowledge_documents(tenant_id, id);
