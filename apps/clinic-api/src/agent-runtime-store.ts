import type { ConversationMessage, ConversationRepository } from "../../agent-runtime/src/conversation-memory.js";
import { splitKnowledgeText, type KnowledgeChunk, type KnowledgeDocument, type KnowledgeRepository } from "../../agent-runtime/src/knowledge-base.js";
import type { ModelUsageRecord, UsageRepository } from "../../agent-runtime/src/usage-metering.js";
import type { AgentEvent, AgentEventRepository } from "../../agent-runtime/src/agent-observability.js";
import type { HandoffRepository, HandoffRequest, HandoffStatus } from "../../agent-runtime/src/human-handoff.js";
import type { TenantAgentAccessStore } from "../../agent-runtime/src/agent-turn-service.js";

type ConversationRow = ConversationMessage;
type KnowledgeRow = { id: string; tenant_id: string; title: string; content: string; source: string; updated_at: string };
type UsageTotalsRow = { input_tokens: number; output_tokens: number; estimated_cost_micros: number };
type HandoffRow = { id: string; tenant_id: string; agent_id: string; conversation_id: string; reason: string; status: HandoffStatus; created_at: string };

export class D1ConversationRepository implements ConversationRepository {
  constructor(private readonly db: D1Database) {}
  async append(message: ConversationMessage): Promise<void> {
    await this.db.prepare("INSERT INTO agent_conversation_messages (id,tenant_id,conversation_id,role,content,created_at) VALUES (?,?,?,?,?,?)")
      .bind(message.id,message.tenantId,message.conversationId,message.role,message.content,message.createdAt).run();
  }
  async listRecent(tenantId: string, conversationId: string, limit: number): Promise<readonly ConversationMessage[]> {
    const result = await this.db.prepare("SELECT id,tenant_id AS tenantId,conversation_id AS conversationId,role,content,created_at AS createdAt FROM agent_conversation_messages WHERE tenant_id=? AND conversation_id=? ORDER BY created_at DESC LIMIT ?")
      .bind(tenantId,conversationId,limit).all<ConversationRow>();
    return result.results.reverse();
  }
  async deleteConversation(tenantId: string, conversationId: string): Promise<void> {
    await this.db.prepare("DELETE FROM agent_conversation_messages WHERE tenant_id=? AND conversation_id=?").bind(tenantId,conversationId).run();
  }
}

export class D1KnowledgeRepository implements KnowledgeRepository {
  constructor(private readonly db: D1Database) {}
  async search(tenantId: string, query: string, limit: number): Promise<readonly KnowledgeChunk[]> {
    const terms = [...new Set(query.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0,8);
    if (!terms.length) return [];
    const conditions = terms.map(() => "(LOWER(title) LIKE ? OR LOWER(chunk_text) LIKE ?)").join(" OR ");
    const bindings = terms.flatMap((term) => [`%${term}%`, `%${term}%`]);
    const result = await this.db.prepare(
      `SELECT document_id,tenant_id,title,chunk_text,source,chunk_index
       FROM agent_knowledge_chunks WHERE tenant_id=? AND (${conditions})
       ORDER BY updated_at DESC LIMIT ?`,
    ).bind(tenantId,...bindings,Math.min(Math.max(limit * 4,limit),40)).all<{
      document_id: string; tenant_id: string; title: string; chunk_text: string; source: string; chunk_index: number;
    }>();
    return result.results.map((row) => {
      const haystack = `${row.title} ${row.chunk_text}`.toLocaleLowerCase();
      const title = row.title.toLocaleLowerCase();
      const hits = terms.reduce((score, term) => score + (title.includes(term) ? 3 : haystack.includes(term) ? 1 : 0), 0);
      return { documentId: row.document_id, tenantId: row.tenant_id, text: row.chunk_text,
        source: row.source || row.title, score: hits + 1 / (row.chunk_index + 1) };
    }).sort((a,b) => b.score - a.score).slice(0,Math.min(Math.max(limit,1),10));
  }
  async upsert(document: KnowledgeDocument): Promise<void> {
    const chunks = splitKnowledgeText(document.content);
    const statements = [
      this.db.prepare("INSERT INTO agent_knowledge_documents (id,tenant_id,title,content,source,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(tenant_id,id) DO UPDATE SET title=excluded.title,content=excluded.content,source=excluded.source,updated_at=excluded.updated_at")
        .bind(document.id,document.tenantId,document.title,document.content,document.source,document.updatedAt),
      this.db.prepare("DELETE FROM agent_knowledge_chunks WHERE tenant_id=? AND document_id=?")
        .bind(document.tenantId,document.id),
      ...chunks.map((chunk, index) => this.db.prepare(
        "INSERT INTO agent_knowledge_chunks (tenant_id,document_id,chunk_index,title,chunk_text,source,updated_at) VALUES (?,?,?,?,?,?,?)",
      ).bind(document.tenantId,document.id,index,document.title,chunk,document.source,document.updatedAt)),
    ];
    await this.db.batch(statements);
  }
  async delete(tenantId: string, documentId: string): Promise<void> {
    await this.db.batch([
      this.db.prepare("DELETE FROM agent_knowledge_chunks WHERE tenant_id=? AND document_id=?").bind(tenantId,documentId),
      this.db.prepare("DELETE FROM agent_knowledge_documents WHERE tenant_id=? AND id=?").bind(tenantId,documentId),
    ]);
  }
}

export class D1UsageRepository implements UsageRepository {
  constructor(private readonly db: D1Database) {}
  async append(record: ModelUsageRecord): Promise<void> {
    await this.db.prepare("INSERT INTO agent_usage_records (id,tenant_id,agent_id,conversation_id,provider_id,model_key,input_tokens,output_tokens,estimated_cost_micros,occurred_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(record.id,record.tenantId,record.agentId,record.conversationId,record.providerId,record.modelKey,record.inputTokens,record.outputTokens,record.estimatedCostMicros,record.occurredAt).run();
  }
  async totals(tenantId: string, since: string) {
    const row = await this.db.prepare("SELECT COALESCE(SUM(input_tokens),0) AS input_tokens,COALESCE(SUM(output_tokens),0) AS output_tokens,COALESCE(SUM(estimated_cost_micros),0) AS estimated_cost_micros FROM agent_usage_records WHERE tenant_id=? AND occurred_at>=?")
      .bind(tenantId,since).first<UsageTotalsRow>();
    return { inputTokens: row?.input_tokens ?? 0, outputTokens: row?.output_tokens ?? 0, estimatedCostMicros: row?.estimated_cost_micros ?? 0 };
  }
}

export class D1AgentEventRepository implements AgentEventRepository {
  constructor(private readonly db: D1Database) {}
  async append(event: AgentEvent): Promise<void> {
    await this.db.prepare("INSERT INTO agent_events (id,tenant_id,agent_id,correlation_id,event_type,occurred_at,duration_ms,error_code,metadata_json) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(event.id,event.tenantId,event.agentId,event.correlationId,event.type,event.occurredAt,event.durationMs ?? null,event.errorCode ?? null,JSON.stringify(event.metadata ?? {})).run();
  }
}

export class D1HandoffRepository implements HandoffRepository {
  constructor(private readonly db: D1Database) {}
  async create(request: HandoffRequest): Promise<void> {
    await this.db.prepare("INSERT INTO agent_handoffs (id,tenant_id,agent_id,conversation_id,reason,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
      .bind(request.id,request.tenantId,request.agentId,request.conversationId,request.reason,request.status,request.createdAt,request.createdAt).run();
  }
  async find(tenantId: string, handoffId: string): Promise<HandoffRequest | null> {
    const row = await this.db.prepare("SELECT id,tenant_id,agent_id,conversation_id,reason,status,created_at FROM agent_handoffs WHERE tenant_id=? AND id=?")
      .bind(tenantId,handoffId).first<HandoffRow>();
    return row ? { id:row.id,tenantId:row.tenant_id,agentId:row.agent_id,conversationId:row.conversation_id,reason:row.reason,status:row.status,createdAt:row.created_at } : null;
  }
  async updateStatus(tenantId: string, handoffId: string, status: HandoffStatus, actorId: string): Promise<void> {
    await this.db.prepare("UPDATE agent_handoffs SET status=?,updated_at=?,updated_by=? WHERE tenant_id=? AND id=?")
      .bind(status,new Date().toISOString(),actorId,tenantId,handoffId).run();
  }
}

export interface StoredTenantModelPolicy {
  readonly tenantId: string;
  readonly defaultProviderId: string;
  readonly defaultModelKey: string;
  readonly allowedModels: readonly string[];
  readonly maxOutputTokens: number;
}
export class D1TenantModelPolicyRepository {
  constructor(private readonly db: D1Database) {}
  async find(tenantId: string): Promise<StoredTenantModelPolicy | null> {
    const row = await this.db.prepare("SELECT tenant_id,default_provider_id,default_model_key,allowed_models_json,max_output_tokens FROM agent_tenant_model_policies WHERE tenant_id=?")
      .bind(tenantId).first<{ tenant_id: string; default_provider_id: string; default_model_key: string; allowed_models_json: string; max_output_tokens: number }>();
    if (!row) return null;
    let allowedModels: unknown;
    try { allowedModels = JSON.parse(row.allowed_models_json); } catch { throw new Error("Stored tenant model policy is malformed."); }
    if (!Array.isArray(allowedModels) || !allowedModels.every((item) => typeof item === "string")) throw new Error("Stored tenant model allowlist is malformed.");
    return Object.freeze({ tenantId: row.tenant_id, defaultProviderId: row.default_provider_id, defaultModelKey: row.default_model_key, allowedModels: Object.freeze(allowedModels), maxOutputTokens: row.max_output_tokens });
  }
}
export class D1PromptTemplateRepository {
  constructor(private readonly db: D1Database) {}
  async find(id: string, version: number) {
    const row = await this.db.prepare("SELECT id,version,vertical,system_instruction,enabled FROM agent_prompt_templates WHERE id=? AND version=? AND enabled=1")
      .bind(id,version).first<{ id: string; version: number; vertical: "clinic"|"sales"|"real_estate"|"restaurant"|"ecommerce"|"local_services"; system_instruction: string; enabled: number }>();
    return row ? Object.freeze({ id: row.id, version: row.version, vertical: row.vertical, systemInstruction: row.system_instruction, enabled: row.enabled === 1 }) : null;
  }
}

export class D1ModelPricingRepository {
  constructor(private readonly db: D1Database) {}
  async find(providerId: string, modelKey: string, at: string) {
    const row = await this.db.prepare("SELECT input_micros_per_million,output_micros_per_million FROM agent_model_pricing WHERE provider_id=? AND model_key=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) ORDER BY effective_from DESC LIMIT 1")
      .bind(providerId,modelKey,at,at).first<{ input_micros_per_million: number; output_micros_per_million: number }>();
    return row ? Object.freeze({ inputMicrosPerMillion: row.input_micros_per_million, outputMicrosPerMillion: row.output_micros_per_million }) : null;
  }
}

export class D1TenantUsageBudgetRepository {
  constructor(private readonly db: D1Database) {}
  async find(tenantId: string) {
    const row = await this.db.prepare("SELECT tenant_id,monthly_limit_micros,hard_limit,updated_at FROM agent_tenant_usage_budgets WHERE tenant_id=?")
      .bind(tenantId).first<{ tenant_id: string; monthly_limit_micros: number; hard_limit: number; updated_at: string }>();
    return row ? Object.freeze({ tenantId: row.tenant_id, monthlyLimitMicros: row.monthly_limit_micros, hardLimit: row.hard_limit === 1, updatedAt: row.updated_at }) : null;
  }
}

export interface HandoffQueueItem extends HandoffRequest {
  readonly assignedTo: string | null;
  readonly priority: "low" | "normal" | "high" | "urgent";
  readonly updatedAt: string;
}
export class D1HandoffQueueRepository {
  constructor(private readonly db: D1Database) {}
  async listQueue(tenantId: string, statuses: readonly HandoffStatus[] = ["open","accepted"], limit = 50): Promise<readonly HandoffQueueItem[]> {
    if (!tenantId.trim()) throw new Error("Tenant scope is required.");
    const safeStatuses = statuses.filter((status) => ["open","accepted","resolved","cancelled"].includes(status));
    if (!safeStatuses.length) return [];
    const placeholders = safeStatuses.map(() => "?").join(",");
    const rows = await this.db.prepare(
      `SELECT id,tenant_id,agent_id,conversation_id,reason,status,created_at,updated_at,assigned_to,priority
       FROM agent_handoffs WHERE tenant_id=? AND status IN (${placeholders})
       ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,created_at ASC LIMIT ?`,
    ).bind(tenantId,...safeStatuses,Math.min(Math.max(limit,1),100)).all<{
      id:string; tenant_id:string; agent_id:string; conversation_id:string; reason:string;
      status:HandoffStatus; created_at:string; updated_at:string; assigned_to:string|null;
      priority:"low"|"normal"|"high"|"urgent";
    }>();
    return Object.freeze(rows.results.map((row) => Object.freeze({
      id:row.id,tenantId:row.tenant_id,agentId:row.agent_id,conversationId:row.conversation_id,
      reason:row.reason,status:row.status,createdAt:row.created_at,updatedAt:row.updated_at,
      assignedTo:row.assigned_to,priority:row.priority,
    })));
  }
  async assign(tenantId: string, handoffId: string, staffUserId: string, priority: "low"|"normal"|"high"|"urgent" = "normal"): Promise<boolean> {
    if (!tenantId.trim() || !handoffId.trim() || !staffUserId.trim()) throw new Error("Tenant, handoff and staff user are required.");
    const result = await this.db.prepare("UPDATE agent_handoffs SET assigned_to=?,priority=?,updated_at=? WHERE tenant_id=? AND id=? AND status IN ('open','accepted')")
      .bind(staffUserId,priority,new Date().toISOString(),tenantId,handoffId).run();
    return (result.meta.changes ?? 0) === 1;
  }
}

/** Fail-closed tenant/agent activation lookup. Missing rows are disabled. */
export class D1TenantAgentAccessStore implements TenantAgentAccessStore {
  constructor(private readonly db: D1Database) {}
  async isEnabled(tenantId: string, agentId: string): Promise<boolean> {
    if (!tenantId.trim() || !agentId.trim()) return false;
    const row = await this.db.prepare(
      "SELECT enabled FROM agent_tenant_agent_access WHERE tenant_id=? AND agent_id=? LIMIT 1",
    ).bind(tenantId, agentId).first<{ enabled: number }>();
    return row?.enabled === 1;
  }
}
