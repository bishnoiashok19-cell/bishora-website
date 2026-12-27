export type HandoffStatus = "open" | "accepted" | "resolved" | "cancelled";
export interface HandoffRequest {
  readonly id: string; readonly tenantId: string; readonly agentId: string; readonly conversationId: string;
  readonly reason: string; readonly status: HandoffStatus; readonly createdAt: string;
}
export interface HandoffRepository {
  create(request: HandoffRequest): Promise<void>;
  find(tenantId: string, handoffId: string): Promise<HandoffRequest | null>;
  updateStatus(tenantId: string, handoffId: string, status: HandoffStatus, actorId: string): Promise<void>;
}
export class HumanHandoffService {
  constructor(private readonly repository: HandoffRepository) {}
  async request(input: HandoffRequest): Promise<HandoffRequest> {
    if (!input.tenantId.trim() || !input.agentId.trim() || !input.conversationId.trim() || !input.id.trim()) throw new Error("Handoff scope is incomplete.");
    if (!input.reason.trim() || input.reason.length > 500) throw new Error("Handoff reason is invalid.");
    if (input.status !== "open" || !Number.isFinite(Date.parse(input.createdAt))) throw new Error("New handoff must start open with a valid timestamp.");
    const request = Object.freeze({ ...input, reason: input.reason.trim() });
    await this.repository.create(request);
    return request;
  }
  async transition(tenantId: string, handoffId: string, next: HandoffStatus, actorId: string): Promise<void> {
    if (!tenantId.trim() || !handoffId.trim() || !actorId.trim()) throw new Error("Handoff scope and actor are required.");
    const current = await this.repository.find(tenantId, handoffId);
    if (!current) throw new Error("Handoff not found.");
    const allowed: Record<HandoffStatus, readonly HandoffStatus[]> = {
      open: ["accepted", "cancelled"], accepted: ["resolved", "cancelled"], resolved: [], cancelled: [],
    };
    if (!allowed[current.status].includes(next)) throw new Error("Invalid handoff status transition.");
    await this.repository.updateStatus(tenantId, handoffId, next, actorId);
  }
}
