-- Phase 11: tenant-scoped intake and staff handoff queue for business verticals.
-- This stores requests only; it does not confirm reservations, orders, property availability or bookings.
CREATE TABLE IF NOT EXISTS customer_vertical_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  vertical TEXT NOT NULL CHECK (vertical IN ('sales','real_estate','restaurant','ecommerce','local_services')),
  request_type TEXT NOT NULL CHECK (length(request_type) BETWEEN 3 AND 32),
  payload_json TEXT NOT NULL CHECK (length(payload_json) <= 4000),
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','in_review','resolved','rejected')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_vertical_requests_tenant_created
  ON customer_vertical_requests(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_vertical_requests_tenant_status
  ON customer_vertical_requests(tenant_id, status, created_at DESC);
