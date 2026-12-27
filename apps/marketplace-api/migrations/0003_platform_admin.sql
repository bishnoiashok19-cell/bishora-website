PRAGMA foreign_keys = ON;

-- Platform control-plane identities are provisioned out-of-band.
-- No public API is allowed to insert or promote platform administrators.
CREATE TABLE IF NOT EXISTS platform_admins (
  id TEXT PRIMARY KEY,
  firebase_uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('platform_super_admin','agent_manager','billing_operator','support_operator','read_only_auditor')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_admins_status_role ON platform_admins(status,role);

CREATE TABLE IF NOT EXISTS platform_agent_catalog (
  slug TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  vertical TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  current_version TEXT NOT NULL DEFAULT '1',
  visibility TEXT NOT NULL DEFAULT 'draft' CHECK (visibility IN ('draft','published','paused','archived')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  amount_minor INTEGER NOT NULL DEFAULT 0 CHECK (amount_minor >= 0),
  billing_interval TEXT NOT NULL CHECK (billing_interval IN ('monthly','yearly','one_time','custom')),
  entitlements_json TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS platform_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE RESTRICT,
  plan_id TEXT NOT NULL REFERENCES platform_plans(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('trialing','active','past_due','paused','cancelled','expired')),
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  provider TEXT NOT NULL DEFAULT 'manual',
  provider_reference TEXT,
  notes TEXT,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_subscriptions_tenant ON platform_subscriptions(tenant_id,status,updated_at DESC);

CREATE TABLE IF NOT EXISTS platform_audit_events (
  id TEXT PRIMARY KEY,
  actor_admin_id TEXT NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  reason TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  correlation_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_audit_created ON platform_audit_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_audit_resource ON platform_audit_events(resource_type,resource_id,created_at DESC);

CREATE TABLE IF NOT EXISTS platform_support_tickets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT REFERENCES customer_tenants(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_customer','resolved','closed')),
  assigned_admin_id TEXT REFERENCES platform_admins(id) ON DELETE SET NULL,
  created_by_user_id TEXT,
  created_by_admin_id TEXT REFERENCES platform_admins(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_support_status ON platform_support_tickets(status,priority,updated_at DESC);

CREATE TABLE IF NOT EXISTS platform_support_notes (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES platform_support_tickets(id) ON DELETE CASCADE,
  author_admin_id TEXT NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_support_notes_ticket ON platform_support_notes(ticket_id,created_at);

-- Seed only the known public catalog entries as unpublished drafts.
INSERT OR IGNORE INTO platform_agent_catalog(slug,display_name,vertical,description,visibility,updated_by) VALUES
('clinic-ai-agent','Clinic AI Agent','healthcare','Clinic information and appointment assistance.','draft','system-migration'),
('sales-lead-agent','Sales Lead Agent','sales','Sales enquiry capture and lead qualification.','draft','system-migration'),
('real-estate-agent','Real Estate Agent','real_estate','Property enquiry and visit scheduling assistance.','draft','system-migration'),
('restaurant-agent','Restaurant Agent','restaurant','Restaurant information and reservation enquiry assistance.','draft','system-migration'),
('ecommerce-support-agent','Ecommerce Support Agent','ecommerce','Store policy and customer support assistance.','draft','system-migration');

CREATE TABLE IF NOT EXISTS platform_operational_events (
 id TEXT PRIMARY KEY,
 severity TEXT NOT NULL CHECK (severity IN ('debug','info','warning','error','critical')),
 service TEXT NOT NULL,
 event_code TEXT NOT NULL,
 message_safe TEXT NOT NULL,
 correlation_id TEXT,
 tenant_id TEXT REFERENCES customer_tenants(id) ON DELETE SET NULL,
 occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_ops_severity_time ON platform_operational_events(severity,occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_ops_correlation ON platform_operational_events(correlation_id);
