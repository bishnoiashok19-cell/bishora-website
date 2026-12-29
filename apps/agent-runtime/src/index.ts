import type { AgentRuntimeConfig, AgentRuntimeFeatureFlags } from "./config.js";

/**
 * BISHORA Agent Runtime — provider-neutral foundation.
 *
 * This module deliberately contains no model SDK, database, network client,
 * secrets or production authentication implementation. The host application
 * must supply verified identity context, persistence and provider adapters.
 */

export type AgentVertical =
  | "clinic"
  | "sales"
  | "real_estate"
  | "restaurant"
  | "ecommerce"
  | "local_services"
  | "custom_business";

export type AgentRole =
  | "platform_operator"
  | "clinic_admin"
  | "doctor"
  | "receptionist"
  | "business_owner"
  | "staff"
  | "public_visitor";

export interface AgentPrincipal {
  readonly userId: string | null;
  readonly tenantId: string | null;
  readonly role: AgentRole;
  readonly doctorId?: string;
  readonly authenticated: boolean;
}

export interface AgentSession {
  readonly sessionId: string;
  readonly tenantId: string;
  readonly agentId: string;
  readonly principal: AgentPrincipal;
  readonly channel: "web" | "whatsapp" | "api";
  readonly correlationId: string;
}

export interface AgentDefinition {
  readonly id: string;
  readonly vertical: AgentVertical;
  readonly version: string;
  readonly displayName: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly allowedRoles: readonly AgentRole[];
  readonly toolIds: readonly string[];
}

export interface AgentInput {
  readonly text: string;
  readonly locale?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface AgentOutput {
  readonly text: string;
  readonly handoffRequired: boolean;
  readonly citations?: readonly string[];
  readonly usage?: ModelUsage;
}

export interface ModelToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: JsonValue;
}
export interface ModelToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: JsonValue;
}
export interface ModelMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly content: string;
  readonly toolCallId?: string;
  readonly name?: string;
  readonly toolCalls?: readonly ModelToolCall[];
}

export interface ModelRequest {
  readonly modelKey: string;
  readonly messages: readonly ModelMessage[];
  readonly maxOutputTokens: number;
  readonly timeoutMs: number;
  /** Host-controlled cancellation; providers must stop network work when aborted. */
  readonly signal?: AbortSignal;
  readonly temperature?: number;
  readonly tools?: readonly ModelToolSpec[];
}

export interface ModelUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
}

export interface ModelResponse {
  readonly text: string;
  readonly finishReason: "stop" | "length" | "refusal" | "error";
  readonly usage?: ModelUsage;
  readonly toolCalls?: readonly ModelToolCall[];
}

export interface ModelProvider {
  generate(request: ModelRequest): Promise<ModelResponse>;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export interface ToolDefinition {
  readonly id: string;
  readonly description: string;
  readonly allowedRoles: readonly AgentRole[];
  readonly risk: "read" | "write" | "external_side_effect";
  readonly parameters?: JsonValue;
  readonly inputValidator: (input: unknown) => input is JsonValue;
  readonly execute: (context: AgentSession, input: JsonValue, signal: AbortSignal) => Promise<JsonValue>;
}

export class AgentRuntimeError extends Error {
  constructor(
    message: string,
    readonly code:
      | "AGENT_NOT_FOUND"
      | "AGENT_DISABLED"
      | "TENANT_CONTEXT_REQUIRED"
      | "TENANT_AGENT_DISABLED"
      | "ROLE_NOT_ALLOWED"
      | "TOOL_NOT_ALLOWED"
      | "INVALID_TOOL_INPUT"
      | "TOOL_TIMEOUT"
      | "MODEL_UNAVAILABLE",
  ) {
    super(message);
    this.name = "AgentRuntimeError";
  }
}

export class AgentRegistry {
  private readonly definitions = new Map<string, AgentDefinition>();

  register(definition: AgentDefinition): void {
    if (!definition.id.trim()) throw new Error("Agent id is required.");
    if (this.definitions.has(definition.id)) {
      throw new Error(`Agent already registered: ${definition.id}`);
    }
    this.definitions.set(definition.id, Object.freeze({
      ...definition,
      allowedRoles: Object.freeze([...definition.allowedRoles]),
      toolIds: Object.freeze([...definition.toolIds]),
    }));
  }

  get(agentId: string): AgentDefinition | undefined {
    return this.definitions.get(agentId);
  }

  listEnabled(vertical?: AgentVertical): readonly AgentDefinition[] {
    return [...this.definitions.values()].filter(
      (agent) => agent.enabled && (!vertical || agent.vertical === vertical),
    );
  }
}

export class ToolRegistry {
  private readonly definitions = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition): void {
    if (!tool.id.trim()) throw new Error("Tool id is required.");
    if (this.definitions.has(tool.id)) {
      throw new Error(`Tool already registered: ${tool.id}`);
    }
    this.definitions.set(tool.id, tool);
  }

  get(toolId: string): ToolDefinition | undefined {
    return this.definitions.get(toolId);
  }

  listForAgent(agent: AgentDefinition, role: AgentRole): readonly ModelToolSpec[] {
    return Object.freeze(agent.toolIds.flatMap((toolId) => {
      const tool = this.definitions.get(toolId);
      if (!tool || !tool.allowedRoles.includes(role)) return [];
      return [{
        name: tool.id,
        description: tool.description,
        parameters: tool.parameters ?? { type: "object", properties: {} },
      }];
    }));
  }

  async execute(
    session: AgentSession,
    agent: AgentDefinition,
    toolId: string,
    input: unknown,
    options: { readonly timeoutMs?: number; readonly confirmExternalAction?: boolean; readonly featureFlags?: AgentRuntimeFeatureFlags } = {},
  ): Promise<JsonValue> {
    if (options.featureFlags?.toolExecution !== true) {
      throw new AgentRuntimeError("Tool execution is disabled by runtime configuration.", "TOOL_NOT_ALLOWED");
    }
    if (!agent.toolIds.includes(toolId)) {
      throw new AgentRuntimeError("Tool is not enabled for this agent.", "TOOL_NOT_ALLOWED");
    }
    const tool = this.definitions.get(toolId);
    if (!tool) throw new AgentRuntimeError("Tool is not registered.", "TOOL_NOT_ALLOWED");
    if (!tool.allowedRoles.includes(session.principal.role)) {
      throw new AgentRuntimeError("Role cannot execute this tool.", "ROLE_NOT_ALLOWED");
    }
    if (!session.tenantId || session.tenantId !== session.principal.tenantId) {
      throw new AgentRuntimeError("Verified tenant context is required.", "TENANT_CONTEXT_REQUIRED");
    }
    if (!tool.inputValidator(input)) {
      throw new AgentRuntimeError("Tool input failed validation.", "INVALID_TOOL_INPUT");
    }
    if (tool.risk === "external_side_effect" &&
      (options.featureFlags?.externalActions !== true || options.confirmExternalAction !== true)) {
      throw new AgentRuntimeError(
        "Explicit confirmation is required before this external action.",
        "TOOL_NOT_ALLOWED",
      );
    }

    const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 5_000, 100), 30_000);
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort("tool_timeout"), timeoutMs);
    try {
      return await Promise.race([
        tool.execute(session, input, controller.signal),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener(
            "abort",
            () => reject(new AgentRuntimeError("Tool execution timed out or was cancelled.", "TOOL_TIMEOUT")),
            { once: true },
          );
        }),
      ]);
    } catch (cause) {
      if (controller.signal.aborted) {
        throw new AgentRuntimeError("Tool execution timed out or was cancelled.", "TOOL_TIMEOUT");
      }
      throw cause;
    } finally {
      clearTimeout(timeoutHandle);
    }
  }
}

export interface AgentRuntimeDependencies {
  readonly config: AgentRuntimeConfig;
  readonly agents: AgentRegistry;
  readonly tools: ToolRegistry;
  readonly model: ModelProvider;
  readonly modelKey: string;
  readonly buildSystemInstruction: (
    agent: AgentDefinition,
    session: AgentSession,
  ) => Promise<string>;
  readonly maxInputCharacters?: number;
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
  readonly temperature?: number;
  readonly priorMessages?: readonly ModelMessage[];
  /** Host callback must verify a user-approved confirmation bound to this session and tool. */
  readonly confirmExternalAction?: (toolId: string, session: AgentSession) => boolean;
  readonly onToolEvent?: (event: { toolId: string; outcome: "completed" | "failed"; durationMs: number; errorCode?: string }) => Promise<void>;
  readonly onProviderEvent?: (event: { outcome: "completed" | "failed"; durationMs: number; errorCode?: string }) => Promise<void>;
}

export async function runAgent(
  dependencies: AgentRuntimeDependencies,
  session: AgentSession,
  input: AgentInput,
): Promise<AgentOutput> {
  if (!dependencies.config.featureFlags.modelExecution) {
    throw new AgentRuntimeError("Model execution is disabled by runtime configuration.", "MODEL_UNAVAILABLE");
  }
  const agent = dependencies.agents.get(session.agentId);
  if (!agent) throw new AgentRuntimeError("Agent not found.", "AGENT_NOT_FOUND");
  if (!agent.enabled) throw new AgentRuntimeError("Agent is disabled.", "AGENT_DISABLED");
  if (!session.tenantId || session.tenantId !== session.principal.tenantId) {
    throw new AgentRuntimeError("Verified tenant context is required.", "TENANT_CONTEXT_REQUIRED");
  }
  if (!agent.allowedRoles.includes(session.principal.role)) {
    throw new AgentRuntimeError("Role cannot use this agent.", "ROLE_NOT_ALLOWED");
  }

  const maxInput = dependencies.maxInputCharacters ?? dependencies.config.maxInputCharacters;
  const text = input.text.trim();
  if (!text || text.length > maxInput) {
    throw new AgentRuntimeError("Input is empty or exceeds the configured limit.", "INVALID_TOOL_INPUT");
  }

  const systemInstruction = await dependencies.buildSystemInstruction(agent, session);
  const timeoutMs = Math.min(Math.max(dependencies.timeoutMs ?? dependencies.config.modelTimeoutMs, 500), 60_000);
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort("model_timeout"), timeoutMs);
  try {
    const messages: ModelMessage[] = [
      { role: "system", content: systemInstruction },
      ...(dependencies.priorMessages ?? []).slice(-20),
      { role: "user", content: text },
    ];
    const availableTools = dependencies.config.featureFlags.toolExecution
      ? dependencies.tools.listForAgent(agent, session.principal.role)
      : [];
    let response: ModelResponse | undefined;
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let toolRounds = 0;
    let toolExecutions = 0;
    while (toolRounds <= 4) {
      const providerStartedAt = Date.now();
      try {
        response = await Promise.race([dependencies.model.generate({
          modelKey: dependencies.modelKey,
          messages,
          maxOutputTokens: dependencies.maxOutputTokens ?? dependencies.config.maxOutputTokens,
          timeoutMs,
          ...(dependencies.temperature !== undefined ? { temperature: dependencies.temperature } : {}),
          ...(availableTools.length ? { tools: availableTools } : {}),
          signal: controller.signal,
        }), new Promise<never>((_, reject) => {
          controller.signal.addEventListener(
            "abort",
            () => reject(new AgentRuntimeError("Model request timed out.", "MODEL_UNAVAILABLE")),
            { once: true },
          );
        })]);
        await dependencies.onProviderEvent?.({ outcome: "completed", durationMs: Math.max(0, Date.now() - providerStartedAt) });
      } catch (providerError) {
        await dependencies.onProviderEvent?.({
          outcome: "failed", durationMs: Math.max(0, Date.now() - providerStartedAt),
          errorCode: providerError instanceof Error && "status" in providerError ? "PROVIDER_HTTP_ERROR" : providerError instanceof AgentRuntimeError ? providerError.code : "PROVIDER_REQUEST_ERROR",
        });
        throw providerError;
      }
      if (controller.signal.aborted) throw new AgentRuntimeError("Model request timed out.", "MODEL_UNAVAILABLE");
      if (response.finishReason === "error") throw new AgentRuntimeError("Model provider returned an error.", "MODEL_UNAVAILABLE");
      if (response.usage) {
        inputTokens += response.usage.inputTokens;
        outputTokens += response.usage.outputTokens;
        totalTokens += response.usage.totalTokens;
      }
      if (!response.toolCalls?.length) break;
      if (!availableTools.length || toolRounds === 4 || toolExecutions + response.toolCalls.length > 8) {
        throw new AgentRuntimeError("Tool-call limit or permission policy was exceeded.", "TOOL_NOT_ALLOWED");
      }
      messages.push({ role: "assistant", content: response.text, toolCalls: response.toolCalls });
      for (const call of response.toolCalls) {
        const toolStartedAt = Date.now();
        try {
          const result = await dependencies.tools.execute(
            session, agent, call.name, call.arguments,
            { timeoutMs: dependencies.config.toolTimeoutMs, featureFlags: dependencies.config.featureFlags, confirmExternalAction: dependencies.confirmExternalAction?.(call.name, session) === true },
          );
          await dependencies.onToolEvent?.({ toolId: call.name, outcome: "completed", durationMs: Math.max(0, Date.now() - toolStartedAt) });
          messages.push({
            role: "tool", toolCallId: call.id, name: call.name,
            content: JSON.stringify(result).slice(0, 8_000),
          });
          toolExecutions += 1;
        } catch (toolError) {
          await dependencies.onToolEvent?.({
            toolId: call.name, outcome: "failed", durationMs: Math.max(0, Date.now() - toolStartedAt),
            errorCode: toolError instanceof AgentRuntimeError ? toolError.code : "TOOL_ERROR",
          });
          throw toolError;
        }
      }
      toolRounds += 1;
    }
    if (!response) throw new AgentRuntimeError("Model provider returned no response.", "MODEL_UNAVAILABLE");
    return {
      text: response.text,
      handoffRequired: response.finishReason === "refusal",
      ...(inputTokens || outputTokens ? { usage: { inputTokens, outputTokens, totalTokens } } : {}),
    };
  } catch (cause) {
    if (cause instanceof AgentRuntimeError) throw cause;
    if (controller.signal.aborted) {
      throw new AgentRuntimeError("Model request timed out.", "MODEL_UNAVAILABLE");
    }
    throw new AgentRuntimeError("Model provider is temporarily unavailable.", "MODEL_UNAVAILABLE");
  } finally {
    clearTimeout(timeoutHandle);
  }
}

export * from "./config.js";

export {
  AuthenticationError,
  hasPermission,
  requirePermission,
  appointmentScope,
  assertTenantScope as assertIdentityTenantScope,
} from "./identity.js";
export type {
  TenantRole, MembershipStatus, VerifiedIdentity, TenantMembership,
  AuthenticatedPrincipal, IdentityVerifier, MembershipRepository, ClinicPermission,
} from "./identity.js";
export * from "./tenant.js";
export * from "./session.js";
export * from "./audit.js";

export * from "./providers.js";
export * from "./provider-adapters.js";
export * from "./model-selection.js";
export * from "./prompts.js";
export * from "./conversation-memory.js";
export { splitKnowledgeText, TenantKnowledgeBase } from "./knowledge-base.js";
export type {
  KnowledgeDocument as KnowledgeBaseDocument, KnowledgeChunk, KnowledgeRepository,
} from "./knowledge-base.js";
export * from "./usage-metering.js";
export * from "./agent-observability.js";
export { HumanHandoffService } from "./human-handoff.js";
export type {
  HandoffStatus, HandoffRequest as AgentHandoffRequest, HandoffRepository,
} from "./human-handoff.js";

export * from "./budget-guard.js";
export * from "./agent-turn-service.js";
export * from "./provider-registry-factory.js";

export {
  customerWorkspaceHasPermission,
  assertCustomerWorkspacePermission,
  validateBusinessProfileInput,
} from "./customer-workspace.js";
export type {
  CustomerWorkspaceRole, WorkspaceMembershipStatus, CustomerSession, BusinessProfile,
  WorkspaceMembership, PurchasedAgent, AgentConfiguration, ConversationSummary,
  UsageBillingSummary, WorkspacePermission, CustomerWorkspaceRepository,
} from "./customer-workspace.js";
export * from "./customer-workspace-service.js";

export * from "./channels.js";
export * from "./vertical-workflows.js";
