import { describe, expect, it, vi } from "vitest";
import {
  AgentRegistry, AgentRuntimeError, ToolRegistry, runAgent,
  type AgentDefinition, type AgentSession, type ToolDefinition,
} from "../src/index.js";
import { createAgentRuntimeConfig } from "../src/config.js";
import {
  AuthenticationError, appointmentScope, hasPermission, resolvePrincipal,
  requirePermission, type MembershipRepository, type VerifiedIdentity,
} from "../src/identity.js";
import { appointmentWhere, createTenantScope, scopeForAppointmentAccess } from "../src/tenant.js";

const definition: AgentDefinition = {
  id: "clinic-assistant", vertical: "clinic", version: "1.0.0",
  displayName: "Clinic Assistant", description: "Fictional test agent",
  enabled: true, allowedRoles: ["clinic_admin", "doctor"], toolIds: ["lookup"],
};
const session: AgentSession = {
  sessionId: "session-1", tenantId: "tenant-1", agentId: definition.id,
  principal: { userId: "user-1", tenantId: "tenant-1", role: "clinic_admin", authenticated: true },
  channel: "api", correlationId: "request-1",
};
const lookupTool: ToolDefinition = {
  id: "lookup", description: "Read-only lookup", allowedRoles: ["clinic_admin"],
  risk: "read", inputValidator: (value): value is { readonly query: string } =>
    typeof value === "object" && value !== null && "query" in value &&
    typeof (value as { query?: unknown }).query === "string",
  execute: async (_context, input) => ({ result: (input as { query: string }).query }),
};

function identity(overrides: Partial<VerifiedIdentity> = {}): VerifiedIdentity {
  return {
    provider: "test-oidc", subject: "subject-1",
    authenticatedAt: new Date(Date.now() - 1_000).toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    ...overrides,
  };
}
function membershipRepo(overrides: Partial<MembershipRepository> = {}): MembershipRepository {
  return {
    findByProviderSubject: async () => ({ userId: "user-1" }),
    findActiveMembership: async () => ({
      membershipId: "membership-1", tenantId: "tenant-1", userId: "user-1",
      role: "clinic_admin", status: "active", doctorId: null,
    }),
    ...overrides,
  };
}

describe("runtime registries and policies", () => {
  it("rejects duplicate agent and tool IDs and filters enabled agents", () => {
    const agents = new AgentRegistry();
    agents.register(definition);
    expect(agents.listEnabled("clinic")).toHaveLength(1);
    expect(() => agents.register(definition)).toThrow(/already registered/);
    const tools = new ToolRegistry();
    tools.register(lookupTool);
    expect(() => tools.register(lookupTool)).toThrow(/already registered/);
  });

  it("rejects tenant mismatch, role mismatch, disabled tools and invalid tool input", async () => {
    const tools = new ToolRegistry();
    tools.register(lookupTool);
    await expect(tools.execute({
      ...session, tenantId: "tenant-other",
    }, definition, "lookup", { query: "x" }, {
      featureFlags: { modelExecution: true, toolExecution: true, knowledgeRetrieval: false, humanHandoff: false, externalActions: false },
    })).rejects.toMatchObject({ code: "TENANT_CONTEXT_REQUIRED" });

    await expect(tools.execute({
      ...session, principal: { ...session.principal, role: "doctor" },
    }, definition, "lookup", { query: "x" }, {
      featureFlags: { modelExecution: true, toolExecution: true, knowledgeRetrieval: false, humanHandoff: false, externalActions: false },
    })).rejects.toMatchObject({ code: "ROLE_NOT_ALLOWED" });

    await expect(tools.execute(session, definition, "not-allowlisted", { query: "x" }, {
      featureFlags: { modelExecution: true, toolExecution: true, knowledgeRetrieval: false, humanHandoff: false, externalActions: false },
    })).rejects.toMatchObject({ code: "TOOL_NOT_ALLOWED" });

    await expect(tools.execute(session, definition, "lookup", { query: 5 }, {
      featureFlags: { modelExecution: true, toolExecution: true, knowledgeRetrieval: false, humanHandoff: false, externalActions: false },
    })).rejects.toMatchObject({ code: "INVALID_TOOL_INPUT" });
  });

  it("requires explicit confirmation and enabled flag for external side effects", async () => {
    const tools = new ToolRegistry();
    tools.register({ ...lookupTool, risk: "external_side_effect" });
    const flags = { modelExecution: true, toolExecution: true, knowledgeRetrieval: false, humanHandoff: false, externalActions: true };
    await expect(tools.execute(session, definition, "lookup", { query: "x" }, {
      featureFlags: flags, confirmExternalAction: false,
    })).rejects.toMatchObject({ code: "TOOL_NOT_ALLOWED" });
    await expect(tools.execute(session, definition, "lookup", { query: "x" }, {
      featureFlags: flags, confirmExternalAction: true,
    })).resolves.toEqual({ result: "x" });
  });

  it("bounds tool execution even if the tool ignores AbortSignal", async () => {
    const tools = new ToolRegistry();
    tools.register({ ...lookupTool, execute: async () => new Promise(() => undefined) });
    await expect(tools.execute(session, definition, "lookup", { query: "x" }, {
      timeoutMs: 100,
      featureFlags: { modelExecution: true, toolExecution: true, knowledgeRetrieval: false, humanHandoff: false, externalActions: false },
    })).rejects.toMatchObject({ code: "TOOL_TIMEOUT" });
  });

  it("aborts a cooperative tool when its deadline expires", async () => {
    const tools = new ToolRegistry();
    let observedSignal: AbortSignal | undefined;
    tools.register({ ...lookupTool, execute: async (_ctx, _input, signal) => {
      observedSignal = signal;
      return new Promise(() => undefined);
    }});
    await expect(tools.execute(session, definition, "lookup", { query: "x" }, {
      timeoutMs: 100,
      featureFlags: { modelExecution: true, toolExecution: true, knowledgeRetrieval: false, humanHandoff: false, externalActions: false },
    })).rejects.toMatchObject({ code: "TOOL_TIMEOUT" });
    expect(observedSignal?.aborted).toBe(true);
  });

  it("enforces model timeout and sends cancellation signal", async () => {
    const agents = new AgentRegistry();
    agents.register(definition);
    let observedSignal: AbortSignal | undefined;
    const pendingModel = { generate: vi.fn(async (request: { signal?: AbortSignal }) => {
      observedSignal = request.signal;
      return new Promise<never>(() => undefined);
    }) };
    const config = createAgentRuntimeConfig({
      featureFlags: { modelExecution: true },
      modelTimeoutMs: 500,
    });
    await expect(runAgent({
      config, agents, tools: new ToolRegistry(), model: pendingModel,
      modelKey: "mock", buildSystemInstruction: async () => "Safe test instructions",
    }, session, { text: "hello" })).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE" });
    expect(observedSignal?.aborted).toBe(true);
  });
});

describe("runtime configuration", () => {
  it("uses safe defaults and accepts bounded overrides", () => {
    const defaults = createAgentRuntimeConfig();
    expect(defaults.featureFlags.modelExecution).toBe(false);
    expect(defaults.featureFlags.externalActions).toBe(false);
    expect(createAgentRuntimeConfig({ maxInputCharacters: 100 }).maxInputCharacters).toBe(100);
  });

  it("rejects invalid bounds and unsafe external-action combinations", () => {
    expect(() => createAgentRuntimeConfig({ maxInputCharacters: 0 })).toThrow();
    expect(() => createAgentRuntimeConfig({ modelTimeoutMs: 999_999 })).toThrow();
    expect(() => createAgentRuntimeConfig({ environment: "production" as "development", featureFlags: { externalActions: true } })).toThrow();
  });
});

describe("identity, RBAC and tenant scope", () => {
  it("resolves a principal only from verified identity and active stored membership", async () => {
    const principal = await resolvePrincipal(identity(), "tenant-1", membershipRepo());
    expect(principal).toMatchObject({ userId: "user-1", tenantId: "tenant-1", role: "clinic_admin" });
    expect(Object.isFrozen(principal)).toBe(true);
  });

  it("rejects missing, expired and non-member identities", async () => {
    await expect(resolvePrincipal(null, "tenant-1", membershipRepo())).rejects.toMatchObject({ status: 401 });
    await expect(resolvePrincipal(identity({ expiresAt: new Date(Date.now() - 1_000).toISOString() }), "tenant-1", membershipRepo())).rejects.toMatchObject({ status: 401 });
    await expect(resolvePrincipal(identity(), "tenant-1", membershipRepo({
      findByProviderSubject: async () => null,
    }))).rejects.toMatchObject({ status: 403 });
  });

  it("rejects inactive membership and invalid doctor binding", async () => {
    await expect(resolvePrincipal(identity(), "tenant-1", membershipRepo({
      findActiveMembership: async () => ({
        membershipId: "m", tenantId: "tenant-1", userId: "user-1",
        role: "doctor", status: "active", doctorId: null,
      }),
    }))).rejects.toMatchObject({ status: 403 });
    await expect(resolvePrincipal(identity(), "tenant-1", membershipRepo({
      findActiveMembership: async () => ({
        membershipId: "m", tenantId: "tenant-1", userId: "user-1",
        role: "clinic_admin", status: "suspended", doctorId: null,
      }),
    }))).rejects.toMatchObject({ status: 403 });
  });

  it("enforces role permissions and doctor-only appointment scope", () => {
    const admin = {
      userId: "user-1", tenantId: "tenant-1", membershipId: "m",
      role: "clinic_admin" as const, doctorId: null, authenticated: true as const,
    };
    const doctor = { ...admin, role: "doctor" as const, doctorId: "doctor-7" };
    expect(hasPermission(admin, "memberships:manage")).toBe(true);
    expect(hasPermission(doctor, "memberships:manage")).toBe(false);
    expect(() => requirePermission(doctor, "audit:read")).toThrow(AuthenticationError);
    expect(appointmentScope(doctor, "read")).toEqual({ tenantId: "tenant-1", doctorId: "doctor-7" });
    expect(appointmentWhere(createTenantScope(doctor))).toEqual({
      sql: "tenant_id = ? AND doctor_id = ?", bindings: ["tenant-1", "doctor-7"],
    });
    expect(scopeForAppointmentAccess(doctor, "write").doctorId).toBe("doctor-7");
  });
});
