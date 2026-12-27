export interface ModelUsageRecord {
  readonly id: string; readonly tenantId: string; readonly agentId: string; readonly conversationId: string;
  readonly providerId: string; readonly modelKey: string; readonly inputTokens: number; readonly outputTokens: number;
  readonly estimatedCostMicros: number; readonly occurredAt: string;
}
export interface ModelPricing { readonly inputMicrosPerMillion: number; readonly outputMicrosPerMillion: number; }
export interface UsageRepository {
  append(record: ModelUsageRecord): Promise<void>;
  totals(tenantId: string, since: string): Promise<{ inputTokens: number; outputTokens: number; estimatedCostMicros: number }>;
}
export function estimateCostMicros(inputTokens: number, outputTokens: number, pricing: ModelPricing): number {
  for (const value of [inputTokens, outputTokens, pricing.inputMicrosPerMillion, pricing.outputMicrosPerMillion]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Usage and pricing values must be non-negative safe integers.");
  }
  const numerator = inputTokens * pricing.inputMicrosPerMillion + outputTokens * pricing.outputMicrosPerMillion;
  if (!Number.isSafeInteger(numerator)) throw new Error("Estimated model cost exceeds the safe accounting range.");
  return Math.ceil(numerator / 1_000_000);
}
export class UsageMeter {
  constructor(private readonly repository: UsageRepository) {}
  async record(record: ModelUsageRecord): Promise<void> {
    if (!record.tenantId.trim() || !record.agentId.trim() || !record.providerId.trim() || !record.modelKey.trim()) throw new Error("Usage record scope is incomplete.");
    if (!Number.isSafeInteger(record.inputTokens) || record.inputTokens < 0 || !Number.isSafeInteger(record.outputTokens) || record.outputTokens < 0 || !Number.isSafeInteger(record.estimatedCostMicros) || record.estimatedCostMicros < 0) throw new Error("Usage record contains invalid counters.");
    if (!Number.isFinite(Date.parse(record.occurredAt))) throw new Error("Usage timestamp is invalid.");
    await this.repository.append(Object.freeze({ ...record }));
  }
  async totals(tenantId: string, since: string) {
    if (!tenantId.trim() || !Number.isFinite(Date.parse(since))) throw new Error("Tenant and valid start date are required.");
    return this.repository.totals(tenantId, since);
  }
}
