-- Public clinic chat widget sessions and messages. Anonymous sessions are short-lived and rate-limited.
CREATE TABLE clinic_chat_sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','waiting_for_human','closed')),
  origin TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_message_at TEXT,
  expires_at TEXT NOT NULL,
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_clinic_chat_sessions_tenant ON clinic_chat_sessions(tenant_id,status,last_message_at DESC);
CREATE TABLE clinic_chat_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('visitor','system','staff')),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (tenant_id,session_id) REFERENCES clinic_chat_sessions(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX idx_clinic_chat_messages_session ON clinic_chat_messages(tenant_id,session_id,created_at);
CREATE TABLE clinic_chat_rate_limits (
  rate_key TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 0)
);
