-- Phase 10 appointment funnel telemetry. Store aggregate event facts only; never patient data.
CREATE TABLE IF NOT EXISTS clinic_analytics_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK(event_type IN ('appointment_slot_search','appointment_booking_confirmed')),
  doctor_id TEXT,
  service_id TEXT,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors(tenant_id,id),
  FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS idx_clinic_analytics_tenant_date
  ON clinic_analytics_events(tenant_id,occurred_at,event_type);
