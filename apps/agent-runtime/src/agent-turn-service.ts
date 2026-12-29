import {
  AgentEventLogger, AgentRuntimeError, ConversationMemory, HumanHandoffService,
  TenantBudgetGuard, TenantKnowledgeBase, UsageMeter,
  assembleSystemPrompt, estimateCostMicros, resolveModelSelection, runAgent,
  type AgentDefinition, type AgentRegistry, type AgentSession, type AgentRuntimeConfig,
  type ModelProviderRegistry, type ToolRegistry,
} from "./index.js";
import type { ModelMessage } from "./index.js";
import type { MessageQuotaPort } from "./marketplace-quota.js";

export interface TenantAgentAccessStore {
  /** Must fail closed when the tenant-agent assignment or enablement record is absent. */
  isEnabled(tenantId: string, agentId: string): Promise<boolean>;
}

export interface RuntimeTenantPolicyStore {
  find(tenantId: string): Promise<{
    tenantId: string; defaultProviderId: string; defaultModelKey: string;
    allowedModels: readonly string[]; maxOutputTokens: number;
  } | null>;
}
export interface RuntimePromptStore {
  find(id: string, version: number): Promise<{
    id: string; version: number; vertical: AgentDefinition["vertical"];
    systemInstruction: string; enabled: boolean;
  } | null>;
}
export interface RuntimePricingStore {
  find(providerId: string, modelKey: string, at: string): Promise<{
    inputMicrosPerMillion: number; outputMicrosPerMillion: number;
  } | null>;
}
export interface AgentTurnDependencies {
  readonly config: AgentRuntimeConfig;
  readonly agents: AgentRegistry;
  readonly tools: ToolRegistry;
  readonly providers: ModelProviderRegistry;
  readonly policies: RuntimeTenantPolicyStore;
  readonly tenantAgentAccess: TenantAgentAccessStore;
  readonly prompts: RuntimePromptStore;
  readonly pricing: RuntimePricingStore;
  readonly memory: ConversationMemory;
  readonly knowledge: TenantKnowledgeBase;
  readonly usage: UsageMeter;
  readonly budget: TenantBudgetGuard;
  readonly events: AgentEventLogger;
  readonly handoffs: HumanHandoffService;
  /** When supplied, every billable turn reserves and settles one monthly message atomically. */
  readonly messageQuota?: MessageQuotaPort;
  readonly createId: (prefix: string) => string;
  readonly confirmExternalAction?: (toolId: string, session: AgentSession) => boolean;
  readonly now?: () => Date;
}
export interface AgentTurnInput {
  readonly text: string;
  readonly locale: string;
  readonly promptTemplateId: string;
  readonly promptVersion: number;
  readonly conversationId: string;
  readonly knowledgeQuery?: string;
}
export interface AgentTurnResult {
  readonly text: string;
  readonly handoffId?: string;
  readonly usage?: { inputTokens: number; outputTokens: number; estimatedCostMicros: number };
  readonly budget: { limitMicros: number; usedMicros: number; remainingMicros: number };
}

/**
 * Server-side composition root for one tenant-scoped turn. Identity/session must
 * be created by the authenticated host; no caller-supplied tenant ID is trusted.
 */
export class AgentTurnService {
  constructor(private readonly deps: AgentTurnDependencies) {}

  async execute(session: AgentSession, input: AgentTurnInput): Promise<AgentTurnResult> {
    const started = this.deps.now?.() ?? new Date();
    const agent = this.deps.agents.get(session.agentId);
    if (!agent?.enabled) throw new AgentRuntimeError("Agent is unavailable.", "AGENT_DISABLED");
    if (!agent.allowedRoles.includes(session.principal.role)) throw new AgentRuntimeError("Role cannot use this agent.", "ROLE_NOT_ALLOWED");
    if (!session.tenantId || session.tenantId !== session.principal.tenantId) {
      throw new AgentRuntimeError("Verified tenant context is required.", "TENANT_CONTEXT_REQUIRED");
    }
    if (!await this.deps.tenantAgentAccess.isEnabled(session.tenantId, agent.id)) {
      throw new AgentRuntimeError("Agent is not enabled for this tenant.", "TENANT_AGENT_DISABLED");
    }
    if (!input.conversationId.trim() || input.conversationId.length > 120) throw new Error("Conversation ID is invalid.");
    if (!input.text.trim() || input.text.length > this.deps.config.maxInputCharacters) throw new Error("Message is empty or exceeds the configured limit.");
    const tenantId = session.tenantId;
    const policy = await this.deps.policies.find(tenantId);
    if (!policy || policy.tenantId !== tenantId) throw new Error("Tenant model policy is not configured.");
    const allowedProviders = [...new Set(policy.allowedModels.map((entry) => entry.split(":")[0]).filter((value): value is string => Boolean(value)))];
    const selection = resolveModelSelection(this.deps.providers, {
      tenantId, allowedProviders, allowedModels: policy.allowedModels,
      defaultSelection: {
        providerId: policy.defaultProviderId, modelKey: policy.defaultModelKey,
        maxOutputTokens: policy.maxOutputTokens,
      },
    });
    const promptData = await this.deps.prompts.find(input.promptTemplateId, input.promptVersion);
    if (!promptData || !promptData.enabled || promptData.vertical !== agent.vertical) {
      throw new Error("An enabled prompt template for this agent vertical is required.");
    }

    const budget = await this.deps.budget.assertCanRun(tenantId, started);
    const pricing = await this.deps.pricing.find(selection.providerId, selection.modelKey, started.toISOString());
    if (!pricing) throw new Error("Current model pricing is missing; paid execution is blocked to prevent unmetered usage.");

    const previous = await this.deps.memory.history(tenantId, input.conversationId, 20);
    const priorMessages: ModelMessage[] = previous
      .filter((message) => message.role === "user" || message.role === "assistant")
      .map((message) => ({ role: message.role, content: message.content }));
    const knowledge = this.deps.config.featureFlags.knowledgeRetrieval
      ? await this.deps.knowledge.retrieve(tenantId, input.knowledgeQuery?.trim() || input.text, 5)
      : [];
    const facts = Object.fromEntries(knowledge.slice(0, 5).map((chunk, index) => [
      `Retrieved reference ${index + 1} — ${chunk.source}`, chunk.text,
    ]));
    const template = {
      id: promptData.id, version: promptData.version, vertical: promptData.vertical,
      systemInstruction: promptData.systemInstruction, enabled: promptData.enabled,
    };
    const systemPrompt = assembleSystemPrompt(template, {
      agent, session, locale: input.locale || "en",
      businessFacts: facts,
    });
    const nowIso = started.toISOString();
    await this.deps.memory.append({
      id: this.deps.createId("msg"), tenantId, conversationId: input.conversationId,
      role: "user", content: input.text, createdAt: nowIso,
    });
    await this.deps.events.write({
      id: this.deps.createId("evt"), tenantId, agentId: agent.id,
      correlationId: session.correlationId, type: "run.started", occurredAt: nowIso,
      metadata: { channel: session.channel, providerId: selection.providerId, modelKey: selection.modelKey },
    });

    let quotaReservationId: string | undefined;
    let quotaSettled = false;
    try {
      if (this.deps.messageQuota) {
        const reservation = await this.deps.messageQuota.reserve({
          tenantId, agentId: agent.id, requestId: this.deps.createId("quota"),
        });
        quotaReservationId = reservation.reservationId;
      }
      const output = await runAgent({
        config: this.deps.config, agents: this.deps.agents, tools: this.deps.tools,
        model: selection.provider, modelKey: selection.modelKey,
        maxOutputTokens: selection.maxOutputTokens,
        ...(selection.temperature !== undefined ? { temperature: selection.temperature } : {}),
        priorMessages,
        ...(this.deps.confirmExternalAction ? { confirmExternalAction: this.deps.confirmExternalAction } : {}),
        onProviderEvent: async (event) => {
          await this.deps.events.write({
            id: this.deps.createId("evt"), tenantId, agentId: agent.id,
            correlationId: session.correlationId,
            type: event.outcome === "completed" ? "provider.request.completed" : "provider.request.failed",
            occurredAt: (this.deps.now?.() ?? new Date()).toISOString(),
            durationMs: event.durationMs,
            ...(event.errorCode ? { errorCode: event.errorCode } : {}),
            metadata: { providerId: selection.providerId, modelKey: selection.modelKey, outcome: event.outcome },
          });
        },
        onToolEvent: async (event) => {
          await this.deps.events.write({
            id: this.deps.createId("evt"), tenantId, agentId: agent.id,
            correlationId: session.correlationId,
            type: event.outcome === "completed" ? "tool.completed" : "tool.failed",
            occurredAt: (this.deps.now?.() ?? new Date()).toISOString(),
            durationMs: event.durationMs,
            ...(event.errorCode ? { errorCode: event.errorCode } : {}),
            metadata: { toolId: event.toolId, status: event.outcome },
          });
        },
        buildSystemInstruction: async () => systemPrompt,
      }, session, { text: input.text, locale: input.locale });

      if (quotaReservationId && this.deps.messageQuota) {
        await this.deps.messageQuota.settle({ reservationId: quotaReservationId, outcome: "commit" });
        quotaSettled = true;
      }
      const finished = this.deps.now?.() ?? new Date();
      let usageResult: AgentTurnResult["usage"];
      if (output.usage) {
        const cost = estimateCostMicros(output.usage.inputTokens, output.usage.outputTokens, pricing);
        await this.deps.usage.record({
          id: this.deps.createId("usage"), tenantId, agentId: agent.id,
          conversationId: input.conversationId, providerId: selection.providerId,
          modelKey: selection.modelKey, inputTokens: output.usage.inputTokens,
          outputTokens: output.usage.outputTokens, estimatedCostMicros: cost,
          occurredAt: finished.toISOString(),
        });
        usageResult = { inputTokens: output.usage.inputTokens, outputTokens: output.usage.outputTokens, estimatedCostMicros: cost };
      }
      await this.deps.memory.append({
        id: this.deps.createId("msg"), tenantId, conversationId: input.conversationId,
        role: "assistant", content: output.text, createdAt: finished.toISOString(),
      });
      let handoffId: string | undefined;
      if (output.handoffRequired && this.deps.config.featureFlags.humanHandoff) {
        handoffId = this.deps.createId("handoff");
        await this.deps.handoffs.request({
          id: handoffId, tenantId, agentId: agent.id, conversationId: input.conversationId,
          reason: "The AI provider declined the request; staff review is required.",
          status: "open", createdAt: finished.toISOString(),
        });
      }
      await this.deps.events.write({
        id: this.deps.createId("evt"), tenantId, agentId: agent.id,
        correlationId: session.correlationId, type: "run.completed",
        occurredAt: finished.toISOString(), durationMs: Math.max(0, finished.getTime() - started.getTime()),
        metadata: { channel: session.channel, providerId: selection.providerId, modelKey: selection.modelKey, ...(handoffId ? { status: "handoff_open" } : {}) },
      });
      return Object.freeze({
        text: output.text, ...(handoffId ? { handoffId } : {}),
        ...(usageResult ? { usage: usageResult } : {}), budget,
      });
    } catch (cause) {
      if (quotaReservationId && !quotaSettled && this.deps.messageQuota) {
        try { await this.deps.messageQuota.settle({ reservationId: quotaReservationId, outcome: "release" }); }
        catch { /* Keep the original runtime error; an unsettled reservation is visible for operator reconciliation. */ }
      }
      const failed = this.deps.now?.() ?? new Date();
      await this.deps.events.write({
        id: this.deps.createId("evt"), tenantId, agentId: agent.id,
        correlationId: session.correlationId, type: "run.failed",
        occurredAt: failed.toISOString(), durationMs: Math.max(0, failed.getTime() - started.getTime()),
        errorCode: cause instanceof AgentRuntimeError ? cause.code : "RUNTIME_ERROR",
        metadata: { channel: session.channel, providerId: selection.providerId, modelKey: selection.modelKey },
      });
      throw cause;
    }
  }
}
