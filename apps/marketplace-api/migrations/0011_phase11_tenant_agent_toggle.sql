ALTER TABLE customer_agent_configs
  ADD COLUMN tenant_enabled INTEGER NOT NULL DEFAULT 0
  CHECK (tenant_enabled IN (0,1));
