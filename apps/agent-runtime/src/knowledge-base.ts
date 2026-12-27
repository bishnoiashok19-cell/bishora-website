export interface KnowledgeDocument {
  readonly id: string; readonly tenantId: string; readonly title: string; readonly content: string;
  readonly source: string; readonly updatedAt: string;
}
export interface KnowledgeChunk {
  readonly documentId: string; readonly tenantId: string; readonly text: string;
  readonly source: string; readonly score: number;
}
export interface KnowledgeRepository {
  search(tenantId: string, query: string, limit: number): Promise<readonly KnowledgeChunk[]>;
  upsert(document: KnowledgeDocument): Promise<void>;
  delete(tenantId: string, documentId: string): Promise<void>;
}
export function splitKnowledgeText(content: string, chunkSize = 1_200, overlap = 160): readonly string[] {
  if (!Number.isInteger(chunkSize) || chunkSize < 200 || chunkSize > 4_000 ||
      !Number.isInteger(overlap) || overlap < 0 || overlap >= chunkSize) {
    throw new Error("Knowledge chunk size or overlap is invalid.");
  }
  const text = content.replace(/\r\n/g, "\n").trim();
  if (!text) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length) {
      const boundary = Math.max(text.lastIndexOf("\n", end), text.lastIndexOf(". ", end), text.lastIndexOf(" ", end));
      if (boundary > start + Math.floor(chunkSize * 0.6)) end = boundary + 1;
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= text.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return Object.freeze(chunks);
}
export class TenantKnowledgeBase {
  constructor(private readonly repository: KnowledgeRepository) {}
  async retrieve(tenantId: string, query: string, limit = 5): Promise<readonly KnowledgeChunk[]> {
    if (!tenantId.trim()) throw new Error("Verified tenant scope is required for retrieval.");
    const cleanQuery = query.trim().slice(0, 2_000);
    if (!cleanQuery) return [];
    const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 10) : 5;
    const chunks = await this.repository.search(tenantId, cleanQuery, safeLimit);
    return Object.freeze(chunks.filter((chunk) => chunk.tenantId === tenantId && chunk.text.trim())
      .map((chunk) => Object.freeze({ ...chunk, text: chunk.text.slice(0, 4_000) })));
  }
  async add(document: KnowledgeDocument): Promise<void> {
    if (!document.tenantId.trim() || !document.id.trim() || !document.title.trim() || !document.content.trim()) throw new Error("Knowledge document is incomplete.");
    if (document.content.length > 200_000) throw new Error("Knowledge document exceeds the ingestion limit.");
    await this.repository.upsert(Object.freeze({ ...document }));
  }
  remove(tenantId: string, documentId: string): Promise<void> {
    if (!tenantId.trim() || !documentId.trim()) throw new Error("Tenant and document IDs are required.");
    return this.repository.delete(tenantId, documentId);
  }
}
