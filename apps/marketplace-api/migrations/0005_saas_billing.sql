PRAGMA foreign_keys = ON;

ALTER TABLE platform_subscriptions ADD COLUMN trial_ends_at TEXT;
ALTER TABLE platform_subscriptions ADD COLUMN current_period_start TEXT;
ALTER TABLE platform_subscriptions ADD COLUMN current_period_end TEXT;
ALTER TABLE platform_subscriptions ADD COLUMN cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK(cancel_at_period_end IN (0,1));
ALTER TABLE platform_subscriptions ADD COLUMN next_plan_id TEXT REFERENCES platform_plans(id) ON DELETE RESTRICT;
ALTER TABLE platform_subscriptions ADD COLUMN grace_until TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_subscriptions_one_current_per_tenant
ON platform_subscriptions(tenant_id)
WHERE status IN ('trialing','active','past_due','paused');

CREATE TABLE IF NOT EXISTS billing_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE RESTRICT,
  subscription_id TEXT REFERENCES platform_subscriptions(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK(status IN ('draft','issued','paid','overdue','void','refunded')),
  currency TEXT NOT NULL,
  subtotal_minor INTEGER NOT NULL CHECK(subtotal_minor >= 0),
  tax_minor INTEGER NOT NULL DEFAULT 0 CHECK(tax_minor >= 0),
  total_minor INTEGER NOT NULL CHECK(total_minor >= 0),
  period_start TEXT,
  period_end TEXT,
  issued_at TEXT,
  due_at TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_billing_invoices_tenant ON billing_invoices(tenant_id,created_at DESC);

CREATE TABLE IF NOT EXISTS billing_payment_attempts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE RESTRICT,
  subscription_id TEXT REFERENCES platform_subscriptions(id) ON DELETE SET NULL,
  invoice_id TEXT REFERENCES billing_invoices(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  provider_order_id TEXT,
  provider_payment_id TEXT,
  amount_minor INTEGER NOT NULL CHECK(amount_minor >= 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('created','pending','authorized','captured','failed','cancelled','refunded')),
  failure_code TEXT,
  failure_message_safe TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_billing_payments_tenant ON billing_payment_attempts(tenant_id,created_at DESC);

CREATE TABLE IF NOT EXISTS billing_plan_change_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE RESTRICT,
  subscription_id TEXT NOT NULL REFERENCES platform_subscriptions(id) ON DELETE RESTRICT,
  from_plan_id TEXT NOT NULL REFERENCES platform_plans(id) ON DELETE RESTRICT,
  to_plan_id TEXT NOT NULL REFERENCES platform_plans(id) ON DELETE RESTRICT,
  change_type TEXT NOT NULL CHECK(change_type IN ('upgrade','downgrade')),
  effective_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','awaiting_payment','scheduled','applied','rejected','cancelled')),
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_billing_plan_changes_tenant ON billing_plan_change_requests(tenant_id,created_at DESC);

CREATE TABLE IF NOT EXISTS billing_webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'received' CHECK(processing_status IN ('received','processed','ignored','failed')),
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  processed_at TEXT,
  UNIQUE(provider,provider_event_id)
);
CREATE INDEX IF NOT EXISTS idx_billing_webhook_status ON billing_webhook_events(processing_status,received_at);

INSERT OR IGNORE INTO platform_plans(id,name,currency,amount_minor,billing_interval,entitlements_json,active)
VALUES ('plan_free_inr','Free','INR',0,'monthly','{"trialDays":14,"agents":1,"monthlyMessages":100,"teamMembers":1,"knowledgeDocuments":3,"channels":["web_widget"]}',1);
