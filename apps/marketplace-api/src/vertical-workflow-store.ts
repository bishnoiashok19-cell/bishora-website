import { VerticalAgentWorkflowService, type VerticalRequestCommand, type VerticalRequestPort, type WorkflowKnowledgePort, type WorkflowHandoffPort, type WorkflowEventPort } from "../../agent-runtime/src/vertical-workflows.js";
import { createD1TenantCatalogReadAdapters } from "./vertical-catalog.js";

type WorkflowDb = D1Database;

/**
 * Marketplace D1 adapters for the operational vertical request workflow.
 * All customer data reads/writes are tenant-scoped. Knowledge retrieval returns
 * no content until the document-processing pipeline has produced indexed text.
 */
class D1VerticalRequestPort implements VerticalRequestPort {
  constructor(private readonly db: WorkflowDb) {}

  async create(command: VerticalRequestCommand) {
    const requestId = `vreq_${crypto.randomUUID().replace(/-/g, "")}`;
    const inserted = await this.db.prepare(
      "INSERT INTO customer_vertical_requests(id,tenant_id,created_by,vertical,request_type,payload_json,idempotency_key) VALUES(?,?,?,?,?,?,?) ON CONFLICT(tenant_id,idempotency_key) DO NOTHING",
    ).bind(
      requestId, command.tenantId, command.actorId, command.vertical,
      command.requestType, JSON.stringify(command.payload), command.idempotencyKey,
    ).run();

    const row = await this.db.prepare(
      "SELECT id,status FROM customer_vertical_requests WHERE tenant_id=? AND idempotency_key=? LIMIT 1",
    ).bind(command.tenantId, command.idempotencyKey)
      .first<{ id: string; status: "received" | "in_review" | "resolved" | "rejected" }>();
    if (!row) throw new Error("VERTICAL_REQUEST_PERSISTENCE_FAILED");
    return Object.freeze({ id: row.id, status: row.status, created: (inserted.meta.changes ?? 0) === 1 });
  }
}

class TenantKnowledgePort implements WorkflowKnowledgePort {
  async retrieve(_tenantId: string, _query: string, _limit: number) {
    // Uploaded files are not yet parsed/indexed into a safe text retrieval store.
    return [];
  }
}

class D1WorkflowHandoffPort implements WorkflowHandoffPort {
  constructor(private readonly db: WorkflowDb) {}

  async request(input: Parameters<WorkflowHandoffPort["request"]>[0]): Promise<void> {
    await this.db.prepare(
      "INSERT INTO customer_agent_handoffs(id,tenant_id,request_id,agent_id,conversation_id,reason,status,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,request_id) DO NOTHING",
    ).bind(
      input.id, input.tenantId, input.id.replace(/^handoff_/, ""),
      input.agentId, input.conversationId, input.reason, input.status, input.createdAt,
    ).run();
  }
}

class D1WorkflowEventPort implements WorkflowEventPort {
  constructor(private readonly db: WorkflowDb) {}

  async write(event: Parameters<WorkflowEventPort["write"]>[0]): Promise<void> {
    const requestId = typeof event.metadata?.requestId === "string" ? event.metadata.requestId : null;
    await this.db.prepare(
      "INSERT OR IGNORE INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)",
    ).bind(
      event.id, event.tenantId, `agent:${event.agentId}`, event.type,
      "vertical_request", requestId,
    ).run();
  }
}

export function createMarketplaceVerticalWorkflowService(db: WorkflowDb): VerticalAgentWorkflowService {
  return new VerticalAgentWorkflowService({
    requests: new D1VerticalRequestPort(db),
    knowledge: new TenantKnowledgePort(),
    handoffs: new D1WorkflowHandoffPort(db),
    events: new D1WorkflowEventPort(db),
    readAdapters: createD1TenantCatalogReadAdapters(db),
    createId: (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`,
  });
}
