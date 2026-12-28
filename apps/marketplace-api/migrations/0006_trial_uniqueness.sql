PRAGMA foreign_keys = ON;

-- Enforce the one-trial-per-workspace rule at the database boundary as well
-- as in the API. This closes the race between concurrent trial-start requests.
CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_subscriptions_one_trial_per_tenant
ON platform_subscriptions(tenant_id)
WHERE trial_ends_at IS NOT NULL;
