-- Phase 2 runtime persistence. Every tenant-owned record carries tenant_id.
CREATE TABLE IF NOT EXISTS agent_conversation_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, conversation_id, id)
);
CREATE INDEX IF NOT EXISTS idx_agent_messages_recent
  ON agent_conversation_messages(tenant_id, conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_knowledge_documents (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_agent_knowledge_updated
  ON agent_knowledge_documents(tenant_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS agent_usage_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  model_key TEXT NOT NULL,
  input_tokens INTEGER NOT NULL CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL CHECK (output_tokens >= 0),
  estimated_cost_micros INTEGER NOT NULL CHECK (estimated_cost_micros >= 0),
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_usage_tenant_date
  ON agent_usage_records(tenant_id, occurred_at);

CREATE TABLE IF NOT EXISTS agent_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  duration_ms INTEGER,
  error_code TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_agent_events_tenant_date
  ON agent_events(tenant_id, occurred_at);

CREATE TABLE IF NOT EXISTS agent_handoffs (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','accepted','resolved','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  assigned_to TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  resolution_note TEXT,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_agent_handoffs_queue
  ON agent_handoffs(tenant_id, status, created_at);

CREATE TABLE IF NOT EXISTS agent_prompt_templates (
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  vertical TEXT NOT NULL,
  system_instruction TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (id, version)
);

CREATE TABLE IF NOT EXISTS agent_tenant_model_policies (
  tenant_id TEXT PRIMARY KEY,
  default_provider_id TEXT NOT NULL,
  default_model_key TEXT NOT NULL,
  allowed_models_json TEXT NOT NULL,
  max_output_tokens INTEGER NOT NULL CHECK (max_output_tokens > 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_model_pricing (
  provider_id TEXT NOT NULL,
  model_key TEXT NOT NULL,
  input_micros_per_million INTEGER NOT NULL CHECK (input_micros_per_million >= 0),
  output_micros_per_million INTEGER NOT NULL CHECK (output_micros_per_million >= 0),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  PRIMARY KEY (provider_id, model_key, effective_from)
);

CREATE TABLE IF NOT EXISTS agent_tenant_usage_budgets (
  tenant_id TEXT PRIMARY KEY,
  monthly_limit_micros INTEGER NOT NULL CHECK (monthly_limit_micros >= 0),
  hard_limit INTEGER NOT NULL DEFAULT 1 CHECK (hard_limit IN (0,1)),
  updated_at TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS agent_knowledge_chunks (
  tenant_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  title TEXT NOT NULL,
  chunk_text TEXT NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, document_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS idx_agent_knowledge_chunks_tenant
  ON agent_knowledge_chunks(tenant_id, updated_at DESC);
