import type { ModelProvider } from "./index.js";
import { ModelProviderRegistry, type ModelProviderDescriptor } from "./providers.js";

export interface ModelSelection {
  readonly providerId: string;
  readonly modelKey: string;
  readonly maxOutputTokens: number;
  readonly temperature?: number;
}
export interface TenantModelPolicy {
  readonly tenantId: string;
  readonly allowedProviders: readonly string[];
  readonly allowedModels: readonly string[];
  readonly defaultSelection: ModelSelection;
}
export class ModelSelectionError extends Error {
  constructor(message: string) { super(message); this.name = "ModelSelectionError"; }
}
/** Resolves tenant-approved models only; callers must load policy from trusted server storage. */
export function resolveModelSelection(
  registry: ModelProviderRegistry,
  policy: TenantModelPolicy,
  requested?: Partial<ModelSelection>,
): { readonly provider: ModelProvider; readonly providerId: string; readonly modelKey: string; readonly maxOutputTokens: number; readonly temperature?: number } {
  if (!policy.tenantId.trim()) throw new ModelSelectionError("Tenant model policy is required.");
  const providerId = requested?.providerId ?? policy.defaultSelection.providerId;
  const modelKey = requested?.modelKey ?? policy.defaultSelection.modelKey;
  if (!policy.allowedProviders.includes(providerId) || !policy.allowedModels.includes(`${providerId}:${modelKey}`)) {
    throw new ModelSelectionError("Requested model is not allowed for this tenant.");
  }
  const registered = registry.resolve(providerId, modelKey);
  const model = registered.descriptor.models.find((item) => item.key === modelKey);
  if (!model) throw new ModelSelectionError("Selected model is not registered.");
  const maxOutputTokens = requested?.maxOutputTokens ?? policy.defaultSelection.maxOutputTokens;
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > model.outputTokenLimit) {
    throw new ModelSelectionError("Output token limit exceeds the model or tenant policy.");
  }
  const temperature = requested?.temperature ?? policy.defaultSelection.temperature;
  if (temperature !== undefined && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)) {
    throw new ModelSelectionError("Temperature must be between 0 and 2.");
  }
  return Object.freeze({ provider: registered.adapter, providerId, modelKey, maxOutputTokens, ...(temperature !== undefined ? { temperature } : {}) });
}
export function publicModelCatalog(registry: ModelProviderRegistry): readonly ModelProviderDescriptor[] {
  return registry.listEnabled();
}
