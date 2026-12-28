import { describe, expect, it, vi } from "vitest";
import type { AgentDefinition, AgentSession } from "../src/index.js";
import {
  VerticalAgentWorkflowService,
  createOperationalAgentDefinitions,
  type OperationalAgentVertical,
  type VerticalRequestType,
} from "../src/vertical-workflows.js";

const verticalCases: readonly {
  vertical: OperationalAgentVertical;
  requestType: VerticalRequestType;
  payload: Record<string, string>;
}[] = [
  { vertical: "clinic", requestType: "appointment_request", payload: { service: "General consultation", preferredDate: "2027-01-05" } },
  { vertical: "sales", requestType: "lead", payload: { name: "Demo Customer", interest: "Website" } },
  { vertical: "real_estate", requestType: "property_enquiry", payload: { propertyType: "Apartment", location: "Jaipur" } },
  { vertical: "restaurant", requestType: "reservation_request", payload: { partySize: "4", preferredDate: "2027-01-05" } },
  { vertical: "ecommerce", requestType: "order_support", payload: { orderReference: "ORDER-DEMO-1", supportReason: "Delivery status" } },
  { vertical: "local_services", requestType: "booking_request", payload: { serviceRequested: "AC service", preferredDate: "2027-01-05" } },
];

function fixture(vertical: OperationalAgentVertical, tenantId = "tenant-a", created = true) {
  const session: AgentSession = {
    sessionId: "session-1",
    tenantId,
    agentId: `${vertical}-agent`,
    principal: { userId: "user-1", tenantId, role: "business_owner", authenticated: true },
    channel: "web",
    correlationId: "corr-1",
  };
  const agent: AgentDefinition = {
    id: session.agentId,
    vertical,
    version: "1",
    displayName: "Test Agent",
    description: "Test",
    enabled: true,
    allowedRoles: ["business_owner"],
    toolIds: [],
  };
  const requests = { create: vi.fn(async () => ({ id: "request-1", status: "received" as const, created })) };
  const knowledge = { retrieve: vi.fn(async () => [
    { tenantId, text: "Tenant approved information", source: "business-profile" },
    { tenantId: "tenant-other", text: "Must never be exposed", source: "other-tenant" },
  ]) };
  const handoffs = { request: vi.fn(async (_input: { id: string }) => undefined) };
  const events = { write: vi.fn(async (_input: { id: string }) => undefined) };
  const service = new VerticalAgentWorkflowService({
    requests, knowledge, handoffs, events,
    createId: (prefix) => `${prefix}-1`,
    now: () => new Date("2026-12-28T10:00:00.000Z"),
  });
  return { service, session, agent, requests, knowledge, handoffs, events };
}

describe("Phase 11 six-agent operational workflow foundation", () => {
  it("registers exactly the six operational agents as disabled and tool-free", () => {
    const definitions = createOperationalAgentDefinitions();
    expect(definitions.map((definition) => definition.id)).toEqual([
      "clinic-ai-agent",
      "sales-lead-agent",
      "real-estate-agent",
      "restaurant-agent",
      "ecommerce-support-agent",
      "local-business-agent",
    ]);
    expect(definitions.every((definition) => !definition.enabled && definition.toolIds.length === 0)).toBe(true);
  });

  it.each(verticalCases)("accepts a tenant-scoped $vertical request and creates staff handoff", async (testCase) => {
    const f = fixture(testCase.vertical);
    const result = await f.service.execute({
      mode: "request",
      session: f.session,
      agent: f.agent,
      conversationId: "conversation-1",
      requestType: testCase.requestType,
      payload: testCase.payload,
      idempotencyKey: "idempotency-1",
    });
    expect(result.mode).toBe("request");
    expect(f.requests.create).toHaveBeenCalledOnce();
    expect(f.handoffs.request).toHaveBeenCalledOnce();
    expect(f.events.write).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ mode: "request", request: { id: "request-1", status: "received" } });
  });


  it("retries handoff and audit idempotently when the request already exists", async () => {
    const f = fixture("sales", "tenant-a", false);
    const input = {
      mode: "request" as const, session: f.session, agent: f.agent, conversationId: "conversation-1",
      requestType: "lead" as const, payload: { interest: "Website" }, idempotencyKey: "idempotency-1",
    };
    const first = await f.service.execute(input);
    const retry = await f.service.execute(input);
    expect(first.mode).toBe("request");
    expect(retry.mode).toBe("request");
    if (first.mode === "request" && retry.mode === "request") {
      expect(first.handoffId).toBe("handoff_request-1");
      expect(retry.handoffId).toBe(first.handoffId);
    }
    expect(f.handoffs.request).toHaveBeenCalledTimes(2);
    expect(f.handoffs.request.mock.calls[0][0].id).toBe(f.handoffs.request.mock.calls[1][0].id);
    expect(f.events.write).toHaveBeenCalledTimes(2);
    expect(f.events.write.mock.calls[0][0].id).toBe(f.events.write.mock.calls[1][0].id);
  });

  it("rejects a session whose verified tenant differs from its principal", async () => {
    const f = fixture("sales");
    const session = { ...f.session, principal: { ...f.session.principal, tenantId: "tenant-b" } };
    await expect(f.service.execute({
      mode: "lookup", session, agent: f.agent, conversationId: "conversation-1", query: "services",
    })).rejects.toThrow("VERIFIED_TENANT_CONTEXT_REQUIRED");
    expect(f.knowledge.retrieve).not.toHaveBeenCalled();
  });

  it("rejects request fields outside the vertical allowlist", async () => {
    const f = fixture("sales");
    await expect(f.service.execute({
      mode: "request", session: f.session, agent: f.agent, conversationId: "conversation-1",
      requestType: "lead", payload: { apiKey: "never-accept" }, idempotencyKey: "idempotency-1",
    })).rejects.toThrow("REQUEST_FIELD_NOT_ALLOWED");
    expect(f.requests.create).not.toHaveBeenCalled();
  });

  it("rejects a request type belonging to another vertical", async () => {
    const f = fixture("restaurant");
    await expect(f.service.execute({
      mode: "request", session: f.session, agent: f.agent, conversationId: "conversation-1",
      requestType: "return_request", payload: { partySize: "2" }, idempotencyKey: "idempotency-1",
    })).rejects.toThrow("REQUEST_TYPE_NOT_ALLOWED_FOR_VERTICAL");
  });

  it("filters cross-tenant knowledge results", async () => {
    const f = fixture("local_services");
    const result = await f.service.execute({
      mode: "lookup", session: f.session, agent: f.agent, conversationId: "conversation-1", query: "opening hours",
    });
    expect(result.mode).toBe("lookup");
    if (result.mode === "lookup") {
      expect(result.summary).toContain("Tenant approved information");
      expect(result.summary).not.toContain("Must never be exposed");
      expect(result.sources).toEqual(["business-profile"]);
    }
  });

  it("does not allow disabled agents to run a workflow", async () => {
    const f = fixture("ecommerce");
    const agent = { ...f.agent, enabled: false };
    await expect(f.service.execute({
      mode: "lookup", session: f.session, agent, conversationId: "conversation-1", query: "order status",
    })).rejects.toThrow("AGENT_NOT_ENABLED_FOR_SESSION");
  });
});
