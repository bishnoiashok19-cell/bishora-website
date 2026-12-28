-- Shared API rate-limit counters. Keys contain only a SHA-256 hash of
-- the Cloudflare client IP and a coarse route bucket; raw IPs are not stored.
CREATE TABLE clinic_api_rate_limits (
  rate_key TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count > 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_clinic_api_rate_limits_window
  ON clinic_api_rate_limits(window_started_at);
