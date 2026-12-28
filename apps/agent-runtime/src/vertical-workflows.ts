import type { AgentDefinition, AgentRole, AgentSession } from "./index.js";

export type OperationalAgentVertical =
  | "clinic"
  | "sales"
  | "real_estate"
  | "restaurant"
  | "ecommerce"
  | "local_services";

export type VerticalRequestType =
  | "appointment_request"
  | "patient_question"
  | "staff_help"
  | "lead"
  | "property_enquiry"
  | "viewing_request"
  | "reservation_request"
  | "catering_request"
  | "order_support"
  | "return_request"
  | "service_enquiry"
  | "booking_request";

export interface WorkflowScope {
  readonly tenantId: string;
  readonly actorId: string;
  readonly correlationId: string;
  readonly conversationId: string;
}

export interface VerticalRequestCommand extends WorkflowScope {
  readonly vertical: OperationalAgentVertical;
  readonly requestType: VerticalRequestType;
  readonly payload: Readonly<Record<string, string>>;
  readonly idempotencyKey: string;
}

export interface VerticalRequestReceipt {
  readonly id: string;
  readonly status: "received" | "in_review" | "resolved" | "rejected";
  readonly created: boolean;
}

export interface VerticalRequestPort {
  /** Must persist idempotently and enforce tenant isolation; repeated keys return the same request ID. */
  create(command: VerticalRequestCommand): Promise<VerticalRequestReceipt>;
}

export interface WorkflowKnowledgePort {
  retrieve(tenantId: string, query: string, limit: number): Promise<readonly {
    readonly tenantId: string;
    readonly text: string;
    readonly source: string;
  }[]>;
}

export interface VerticalReadAdapter {
  /** Implementations must use tenant-owned records and must not mutate external state. */
  lookup(scope: WorkflowScope, query: string): Promise<{
    readonly summary: string;
    readonly sources: readonly string[];
    readonly observedAt: string;
  } | null>;
}

export interface WorkflowHandoffPort {
  request(input: {
    readonly id: string;
    readonly tenantId: string;
    readonly agentId: string;
    readonly conversationId: string;
    readonly reason: string;
    readonly status: "open";
    readonly createdAt: string;
  }): Promise<unknown>;
}

export interface WorkflowEventPort {
  write(event: {
    readonly id: string;
    readonly tenantId: string;
    readonly agentId: string;
    readonly correlationId: string;
    readonly type: "handoff.created";
    readonly occurredAt: string;
    readonly metadata?: Readonly<Record<string, string | number | boolean>>;
  }): Promise<void>;
}

export interface VerticalWorkflowDependencies {
  readonly requests: VerticalRequestPort;
  readonly knowledge: WorkflowKnowledgePort;
  readonly handoffs: WorkflowHandoffPort;
  readonly events: WorkflowEventPort;
  readonly readAdapters?: Partial<Record<OperationalAgentVertical, VerticalReadAdapter>>;
  readonly createId: (prefix: string) => string;
  readonly now?: () => Date;
}

/**
 * Canonical runtime catalogue for the six operational agents in Phase 11.
 * They are deliberately disabled and tool-free until tenant configuration,
 * reviewed adapters, runtime enable enforcement and owner approval are in place.
 */
export function createOperationalAgentDefinitions(): readonly AgentDefinition[] {
  const definitions: readonly {
    id: string;
    vertical: OperationalAgentVertical;
    displayName: string;
    description: string;
    allowedRoles: readonly AgentRole[];
  }[] = [
    {
      id: "clinic-ai-agent",
      vertical: "clinic",
      displayName: "Clinic AI Agent",
      description: "Answers clinic-approved questions and collects appointment or staff-help requests.",
      allowedRoles: ["clinic_admin", "doctor", "receptionist", "public_visitor"],
    },
    {
      id: "sales-lead-agent",
      vertical: "sales",
      displayName: "Sales Agent",
      description: "Qualifies sales enquiries and prepares a tenant-scoped staff handoff.",
      allowedRoles: ["business_owner", "staff", "public_visitor"],
    },
    {
      id: "real-estate-agent",
      vertical: "real_estate",
      displayName: "Real Estate Agent",
      description: "Collects property enquiries and viewing preferences without claiming availability.",
      allowedRoles: ["business_owner", "staff", "public_visitor"],
    },
    {
      id: "restaurant-agent",
      vertical: "restaurant",
      displayName: "Restaurant Agent",
      description: "Collects reservation and catering requests without confirming a booking.",
      allowedRoles: ["business_owner", "staff", "public_visitor"],
    },
    {
      id: "ecommerce-support-agent",
      vertical: "ecommerce",
      displayName: "E-commerce Agent",
      description: "Collects order-support and return enquiries without changing store orders.",
      allowedRoles: ["business_owner", "staff", "public_visitor"],
    },
    {
      id: "local-business-agent",
      vertical: "local_services",
      displayName: "Local Business Agent",
      description: "Collects service enquiries and booking requests for local businesses.",
      allowedRoles: ["business_owner", "staff", "public_visitor"],
    },
  ];
  return Object.freeze(definitions.map((definition) => Object.freeze({
    ...definition,
    version: "1",
    enabled: false,
    allowedRoles: Object.freeze([...definition.allowedRoles]),
    toolIds: Object.freeze([] as string[]),
  })));
}

export type VerticalWorkflowInput =
  | {
      readonly mode: "lookup";
      readonly session: AgentSession;
      readonly agent: AgentDefinition;
      readonly conversationId: string;
      readonly query: string;
    }
  | {
      readonly mode: "request";
      readonly session: AgentSession;
      readonly agent: AgentDefinition;
      readonly conversationId: string;
      readonly requestType: VerticalRequestType;
      readonly payload: Readonly<Record<string, unknown>>;
      readonly idempotencyKey: string;
      readonly handoffReason?: string;
    };

export type VerticalWorkflowResult =
  | {
      readonly mode: "lookup";
      readonly summary: string;
      readonly sources: readonly string[];
      readonly observedAt?: string;
    }
  | {
      readonly mode: "request";
      readonly request: VerticalRequestReceipt;
      readonly handoffId?: string;
    };

const REQUEST_TYPES: Readonly<Record<OperationalAgentVertical, readonly VerticalRequestType[]>> = {
  clinic: ["appointment_request", "patient_question", "staff_help"],
  sales: ["lead"],
  real_estate: ["property_enquiry", "viewing_request"],
  restaurant: ["reservation_request", "catering_request"],
  ecommerce: ["order_support", "return_request"],
  local_services: ["service_enquiry", "booking_request"],
};

const REQUEST_FIELDS: Readonly<Record<OperationalAgentVertical, readonly string[]>> = {
  clinic: ["service", "preferredDate", "preferredTime", "doctorPreference", "contact", "question"],
  sales: ["name", "contact", "interest", "budgetBand", "timeline", "notes"],
  real_estate: ["transactionType", "propertyType", "location", "budgetBand", "bedrooms", "moveTimeline", "preferredVisit", "notes"],
  restaurant: ["partySize", "preferredDate", "preferredTime", "menuInterest", "specialRequest", "contact"],
  ecommerce: ["orderReference", "supportReason", "productReference", "issueSummary", "contact"],
  local_services: ["serviceRequested", "serviceLocation", "preferredDate", "preferredTime", "customerQuestion", "contact"],
};

const SENSITIVE_FIELD = /(password|secret|api.?key|token|card.?number|cvv|aadhaar|pan.?number|medical.?record)/i;

function assertScope(input: VerticalWorkflowInput): OperationalAgentVertical {
  const { session, agent, conversationId } = input;
  if (!session.tenantId || session.tenantId !== session.principal.tenantId) {
    throw new Error("VERIFIED_TENANT_CONTEXT_REQUIRED");
  }
  if (!session.principal.authenticated && session.principal.role !== "public_visitor") {
    throw new Error("AUTHENTICATION_REQUIRED");
  }
  if (!agent.enabled || agent.id !== session.agentId) throw new Error("AGENT_NOT_ENABLED_FOR_SESSION");
  if (!agent.allowedRoles.includes(session.principal.role)) throw new Error("AGENT_ROLE_NOT_ALLOWED");
  if (!conversationId.trim() || conversationId.length > 120) throw new Error("CONVERSATION_ID_INVALID");
  if (agent.vertical === "custom_business") throw new Error("CUSTOM_BUILDER_IS_NOT_AN_OPERATIONAL_VERTICAL");
  return agent.vertical;
}

function cleanPayload(
  vertical: OperationalAgentVertical,
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> {
  const allowed = REQUEST_FIELDS[vertical];
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!allowed.includes(key) || SENSITIVE_FIELD.test(key)) throw new Error("REQUEST_FIELD_NOT_ALLOWED");
    if (typeof value !== "string" && typeof value !== "number") throw new Error("REQUEST_FIELD_TYPE_INVALID");
    const cleaned = String(value).trim();
    if (!cleaned || cleaned.length > 500) throw new Error("REQUEST_FIELD_LENGTH_INVALID");
    result[key] = cleaned;
  }
  if (Object.keys(result).length === 0) throw new Error("REQUEST_DETAILS_REQUIRED");
  return Object.freeze(result);
}

/**
 * Shared operational workflow for the six customer-facing agents.
 *
 * It provides tenant-scoped read-only lookup and idempotent request intake
 * followed by a staff handoff. Provider-specific inventory, reservation,
 * order, calendar and CRM mutations are intentionally not simulated here:
 * they require a separately reviewed tenant-owned adapter.
 */
export class VerticalAgentWorkflowService {
  constructor(private readonly deps: VerticalWorkflowDependencies) {}

  async execute(input: VerticalWorkflowInput): Promise<VerticalWorkflowResult> {
    const vertical = assertScope(input);
    const scope: WorkflowScope = {
      tenantId: input.session.tenantId,
      actorId: input.session.principal.userId ?? "public_visitor",
      correlationId: input.session.correlationId,
      conversationId: input.conversationId,
    };

    if (input.mode === "lookup") {
      const query = input.query.trim().slice(0, 2_000);
      if (!query) throw new Error("LOOKUP_QUERY_REQUIRED");
      const adapter = this.deps.readAdapters?.[vertical];
      if (adapter) {
        const result = await adapter.lookup(scope, query);
        if (result) {
          if (!result.summary.trim() || !Number.isFinite(Date.parse(result.observedAt))) {
            throw new Error("READ_ADAPTER_RESULT_INVALID");
          }
          return Object.freeze({
            mode: "lookup",
            summary: result.summary.slice(0, 4_000),
            sources: Object.freeze(result.sources.filter(Boolean).slice(0, 8)),
            observedAt: result.observedAt,
          });
        }
      }
      const chunks = await this.deps.knowledge.retrieve(scope.tenantId, query, 5);
      const safeChunks = chunks.filter((chunk) => chunk.tenantId === scope.tenantId && chunk.text.trim()).slice(0, 5);
      return Object.freeze({
        mode: "lookup",
        summary: safeChunks.map((chunk) => chunk.text.slice(0, 1_200)).join("\n\n"),
        sources: Object.freeze(safeChunks.map((chunk) => chunk.source).filter(Boolean)),
      });
    }

    if (!REQUEST_TYPES[vertical].includes(input.requestType)) throw new Error("REQUEST_TYPE_NOT_ALLOWED_FOR_VERTICAL");
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 160) throw new Error("IDEMPOTENCY_KEY_INVALID");
    const payload = cleanPayload(vertical, input.payload);
    const request = await this.deps.requests.create({
      ...scope,
      vertical,
      requestType: input.requestType,
      payload,
      idempotencyKey: input.idempotencyKey,
    });
    // A request may already be persisted while a previous handoff write failed.
    // Derive stable IDs from the idempotent request ID and always retry the
    // handoff/event writes; adapters must upsert/insert-ignore by these IDs.
    const now = this.deps.now?.() ?? new Date();
    const handoffId = `handoff_${request.id}`;
    await this.deps.handoffs.request({
      id: handoffId,
      tenantId: scope.tenantId,
      agentId: input.agent.id,
      conversationId: input.conversationId,
      reason: (input.handoffReason?.trim() || "Customer request requires authorised staff follow-up.").slice(0, 500),
      status: "open",
      createdAt: now.toISOString(),
    });
    await this.deps.events.write({
      id: `evt_${request.id}`,
      tenantId: scope.tenantId,
      agentId: input.agent.id,
      correlationId: scope.correlationId,
      type: "handoff.created",
      occurredAt: now.toISOString(),
      metadata: { vertical, requestId: request.id, requestStatus: request.status },
    });
    return Object.freeze({ mode: "request", request, handoffId });
  }
}
