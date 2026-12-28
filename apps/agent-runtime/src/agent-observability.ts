export interface AgentEvent {
  readonly id: string; readonly tenantId: string; readonly agentId: string; readonly correlationId: string;
  readonly type: "run.started" | "run.completed" | "run.failed" | "tool.started" | "tool.completed" | "tool.failed" | "provider.request.completed" | "provider.request.failed" | "handoff.created";
  readonly occurredAt: string; readonly durationMs?: number; readonly errorCode?: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}
export interface AgentEventRepository { append(event: AgentEvent): Promise<void>; }
const SAFE_METADATA = new Set(["channel", "providerId", "modelKey", "toolId", "reason", "status", "attempt", "vertical", "requestId", "requestStatus"]);
export class AgentEventLogger {
  constructor(private readonly repository: AgentEventRepository) {}
  async write(event: AgentEvent): Promise<void> {
    if (!event.tenantId.trim() || !event.agentId.trim() || !event.correlationId.trim()) throw new Error("Agent event scope is required.");
    if (!Number.isFinite(Date.parse(event.occurredAt))) throw new Error("Agent event timestamp is invalid.");
    const metadata = Object.fromEntries(Object.entries(event.metadata ?? {}).filter(([key, value]) =>
      SAFE_METADATA.has(key) && (typeof value !== "string" || value.length <= 120)));
    await this.repository.append(Object.freeze({ ...event, ...(event.metadata ? { metadata: Object.freeze(metadata) } : {}) }));
  }
}
export interface RetryPolicy { readonly maxAttempts: number; readonly baseDelayMs: number; readonly maxDelayMs: number; }
export function retryDelayMs(attempt: number, policy: RetryPolicy): number {
  if (!Number.isInteger(attempt) || attempt < 1 || !Number.isInteger(policy.maxAttempts) || policy.maxAttempts < 1) throw new Error("Retry policy is invalid.");
  return Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** Math.min(attempt - 1, 10));
}
/** Retry only explicitly classified transient failures; callers must use idempotency for writes. */
export async function withTransientRecovery<T>(
  operation: (attempt: number) => Promise<T>,
  isRetryable: (error: unknown) => boolean,
  policy: RetryPolicy,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try { return await operation(attempt); }
    catch (error) {
      if (attempt >= policy.maxAttempts || !isRetryable(error)) throw error;
      await sleep(retryDelayMs(attempt, policy));
    }
  }
}
