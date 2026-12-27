export interface TenantUsageBudget {
  readonly tenantId: string;
  readonly monthlyLimitMicros: number;
  readonly hardLimit: boolean;
  readonly updatedAt: string;
}
export interface BudgetRepository {
  find(tenantId: string): Promise<TenantUsageBudget | null>;
}
export interface BudgetUsageReader {
  totals(tenantId: string, since: string): Promise<{ estimatedCostMicros: number }>;
}
export class BudgetExceededError extends Error {
  constructor(message = "This tenant has reached its configured AI usage budget.") { super(message); this.name = "BudgetExceededError"; }
}
/** Fail-closed spend guard. A missing tenant budget blocks paid model execution. */
export class TenantBudgetGuard {
  constructor(private readonly budgets: BudgetRepository, private readonly usage: BudgetUsageReader) {}
  async assertCanRun(tenantId: string, now = new Date()): Promise<{ limitMicros: number; usedMicros: number; remainingMicros: number }> {
    if (!tenantId.trim()) throw new Error("Verified tenant scope is required.");
    const budget = await this.budgets.find(tenantId);
    if (!budget) throw new BudgetExceededError("No AI spending limit is configured for this tenant.");
    if (!Number.isSafeInteger(budget.monthlyLimitMicros) || budget.monthlyLimitMicros < 0) throw new Error("Tenant AI budget is invalid.");
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const totals = await this.usage.totals(tenantId, start);
    const usedMicros = totals.estimatedCostMicros;
    if (!Number.isSafeInteger(usedMicros) || usedMicros < 0) throw new Error("Stored usage total is invalid.");
    const remainingMicros = Math.max(0, budget.monthlyLimitMicros - usedMicros);
    if (budget.hardLimit && usedMicros >= budget.monthlyLimitMicros) throw new BudgetExceededError();
    return Object.freeze({ limitMicros: budget.monthlyLimitMicros, usedMicros, remainingMicros });
  }
}
