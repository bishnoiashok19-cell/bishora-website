import type { TenantAgentAccessStore } from "../../agent-runtime/src/agent-turn-service.js";

type TenantAgentAccessDb = D1Database;

/**
 * Authoritative tenant-agent gate for model-turn composition.
 * Missing assignment/configuration is disabled by default; the lookup is always
 * scoped by both the verified tenant ID and canonical agent slug.
 */
export class D1TenantAgentAccessStore implements TenantAgentAccessStore {
  constructor(private readonly db: TenantAgentAccessDb) {}

  async isEnabled(tenantId: string, agentId: string): Promise<boolean> {
    if (!tenantId.trim() || !agentId.trim()) return false;
    const row = await this.db.prepare(
      "SELECT p.status AS assignmentStatus, c.tenant_enabled AS tenantEnabled FROM customer_purchased_agents p JOIN customer_agent_configs c ON c.tenant_id=p.tenant_id AND c.agent_slug=p.agent_slug WHERE p.tenant_id=? AND p.agent_slug=? LIMIT 1",
    ).bind(tenantId, agentId).first<{ assignmentStatus: string; tenantEnabled: number }>();
    return row?.assignmentStatus === "active" && row.tenantEnabled === 1;
  }
}
