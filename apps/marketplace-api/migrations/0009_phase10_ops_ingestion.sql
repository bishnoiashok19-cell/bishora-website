-- Phase 10: indexes for authenticated cross-worker operational event ingestion and dashboard queries.
CREATE INDEX IF NOT EXISTS idx_platform_ops_service_time
  ON platform_operational_events(service,occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_ops_tenant_time
  ON platform_operational_events(tenant_id,occurred_at DESC);
