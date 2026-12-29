import { describe, expect, it, vi } from "vitest";
import {
  AgentRegistry,
  AgentRuntimeError,
  AgentTurnService,
  createAgentRuntimeConfig,
  type AgentDefinition,
  type AgentSession,
  type AgentTurnDependencies,
} from "../src/index.js";

const agent: AgentDefinition = {
  id: "sales-lead-agent",
  vertical: "sales",
  version: "1",
  displayName: "Sales Agent",
  description: "Tenant-scoped sales intake",
  enabled: true,
  allowedRoles: ["business_owner"],
  toolIds: [],
};

const session: AgentSession = {
  sessionId: "session-a",
  tenantId: "tenant-a",
  agentId: agent.id,
  principal: { userId: "user-a", tenantId: "tenant-a", role: "business_owner", authenticated: true },
  channel: "api",
  correlationId: "corr-a",
};

function service(isEnabled: boolean) {
  const agents = new AgentRegistry();
  agents.register(agent);
  const isEnabledForTenant = vi.fn(async () => isEnabled);
  const findPolicy = vi.fn(async () => null);
  const dependencies = {
    config: createAgentRuntimeConfig({ environment: "test", featureFlags: { modelExecution: true } }),
    agents,
    tenantAgentAccess: { isEnabled: isEnabledForTenant },
    policies: { find: findPolicy },
  } as unknown as AgentTurnDependencies;
  return { instance: new AgentTurnService(dependencies), isEnabledForTenant, findPolicy };
}

describe("authoritative tenant agent runtime gate", () => {
  it("blocks a disabled tenant agent before model policy, prompt or provider work", async () => {
    const f = service(false);
    await expect(f.instance.execute(session, {
      text: "Please qualify this lead",
      locale: "en-IN",
      promptTemplateId: "sales-v1",
      promptVersion: 1,
      conversationId: "conversation-a",
    })).rejects.toMatchObject({ code: "TENANT_AGENT_DISABLED" });
    expect(f.isEnabledForTenant).toHaveBeenCalledWith("tenant-a", "sales-lead-agent");
    expect(f.findPolicy).not.toHaveBeenCalled();
  });

  it("checks enablement independently for each verified tenant", async () => {
    const f = service(true);
    const tenantB = { ...session, tenantId: "tenant-b", principal: { ...session.principal, tenantId: "tenant-b" } };
    await expect(f.instance.execute(tenantB, {
      text: "Please qualify this lead",
      locale: "en-IN",
      promptTemplateId: "sales-v1",
      promptVersion: 1,
      conversationId: "conversation-b",
    })).rejects.not.toThrow(new AgentRuntimeError("unused", "TENANT_AGENT_DISABLED"));
    expect(f.isEnabledForTenant).toHaveBeenCalledWith("tenant-b", "sales-lead-agent");
    expect(f.findPolicy).toHaveBeenCalledWith("tenant-b");
  });
});
