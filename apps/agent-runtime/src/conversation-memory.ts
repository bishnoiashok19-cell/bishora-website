export type ConversationRole = "user" | "assistant" | "system";
export interface ConversationMessage {
  readonly id: string; readonly tenantId: string; readonly conversationId: string;
  readonly role: ConversationRole; readonly content: string; readonly createdAt: string;
}
export interface ConversationRepository {
  append(message: ConversationMessage): Promise<void>;
  listRecent(tenantId: string, conversationId: string, limit: number): Promise<readonly ConversationMessage[]>;
  deleteConversation(tenantId: string, conversationId: string): Promise<void>;
}
export class ConversationMemory {
  constructor(private readonly repository: ConversationRepository, private readonly maxMessageCharacters = 8_000) {}
  async append(input: ConversationMessage): Promise<void> {
    if (!input.tenantId.trim() || !input.conversationId.trim() || !input.id.trim()) throw new Error("Conversation scope and message ID are required.");
    if (!input.content.trim() || input.content.length > this.maxMessageCharacters) throw new Error("Conversation message is empty or too large.");
    if (!Number.isFinite(Date.parse(input.createdAt))) throw new Error("Message timestamp is invalid.");
    await this.repository.append(Object.freeze({ ...input }));
  }
  async history(tenantId: string, conversationId: string, limit = 20): Promise<readonly ConversationMessage[]> {
    if (!tenantId.trim() || !conversationId.trim()) throw new Error("Tenant and conversation scope are required.");
    const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 20;
    const rows = await this.repository.listRecent(tenantId, conversationId, safeLimit);
    return Object.freeze(rows.filter((row) => row.tenantId === tenantId && row.conversationId === conversationId)
      .map((row) => Object.freeze({ ...row })));
  }
  delete(tenantId: string, conversationId: string): Promise<void> {
    if (!tenantId.trim() || !conversationId.trim()) throw new Error("Tenant and conversation scope are required.");
    return this.repository.deleteConversation(tenantId, conversationId);
  }
}
