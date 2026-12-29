-- Phase 11: tenant-owned, read-only business catalog records for vertical lookups.
-- These records are not a provider integration and cannot confirm bookings, orders or availability.
CREATE TABLE IF NOT EXISTS customer_vertical_catalog_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES customer_tenants(id) ON DELETE CASCADE,
  vertical TEXT NOT NULL CHECK (vertical IN ('real_estate','restaurant','ecommerce','local_services')),
  record_type TEXT NOT NULL CHECK (record_type IN ('property','menu_item','product','service','business_policy')),
  record_json TEXT NOT NULL CHECK (length(record_json) BETWEEN 2 AND 6000),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_by TEXT NOT NULL REFERENCES customer_users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_vertical_catalog_tenant_vertical_status
  ON customer_vertical_catalog_records(tenant_id, vertical, status, updated_at DESC);
