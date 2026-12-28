-- Phase 10: short-lived, pseudonymous first-party visitor session for appointment funnel counts.
ALTER TABLE clinic_analytics_events ADD COLUMN visitor_session_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_clinic_analytics_visitor
  ON clinic_analytics_events(tenant_id,event_type,visitor_session_hash,occurred_at);
