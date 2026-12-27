import type { ConversationMessage, ConversationRepository } from "../../agent-runtime/src/conversation-memory.js";
import type { KnowledgeChunk, KnowledgeDocument, KnowledgeRepository } from "../../agent-runtime/src/knowledge-base.js";
import type { ModelUsageRecord, UsageRepository } from "../../agent-runtime/src/usage-metering.js";
import type { AgentEvent, AgentEventRepository } from "../../agent-runtime/src/agent-observability.js";
import type { HandoffRepository, HandoffRequest, HandoffStatus } from "../../agent-runtime/src/human-handoff.js";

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
    const terms = query.split(/\s+/).filter((term) => term.length > 2).slice(0,5);
    if (!terms.length) return [];
    const conditions = terms.map(() => "content LIKE ?").join(" OR ");
    const statement = this.db.prepare(`SELECT id,tenant_id,title,content,source,updated_at FROM agent_knowledge_documents WHERE tenant_id=? AND (${conditions}) ORDER BY updated_at DESC LIMIT ?`);
    const result = await statement.bind(tenantId,...terms.map((term) => `%${term.replace(/[%_\\]/g,"")} %`.replace(" %","%")),limit).all<KnowledgeRow>();
    return result.results.map((row) => ({
      documentId: row.id, tenantId: row.tenant_id,
      text: row.content.slice(0,4_000), source: row.source || row.title, score: 1,
    }));
  }
  async upsert(document: KnowledgeDocument): Promise<void> {
    await this.db.prepare("INSERT INTO agent_knowledge_documents (id,tenant_id,title,content,source,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(tenant_id,id) DO UPDATE SET title=excluded.title,content=excluded.content,source=excluded.source,updated_at=excluded.updated_at")
      .bind(document.id,document.tenantId,document.title,document.content,document.source,document.updatedAt).run();
  }
  async delete(tenantId: string, documentId: string): Promise<void> {
    await this.db.prepare("DELETE FROM agent_knowledge_documents WHERE tenant_id=? AND id=?").bind(tenantId,documentId).run();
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
