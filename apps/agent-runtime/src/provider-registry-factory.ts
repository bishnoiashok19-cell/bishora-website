import type { ModelProvider } from "./index.js";
import { GeminiGenerateContentAdapter, OpenAIChatAdapter, type ProviderAdapterOptions } from "./provider-adapters.js";
import { ModelProviderRegistry, type ModelDescriptor } from "./providers.js";

export interface ServerProviderSecrets {
  readonly openaiApiKey?: string;
  readonly geminiApiKey?: string;
}
export interface ProviderCatalogEntry {
  readonly id: "openai" | "gemini";
  readonly displayName: string;
  readonly models: readonly ModelDescriptor[];
}
export interface ProviderRegistryOptions {
  readonly secrets: ServerProviderSecrets;
  readonly catalog: readonly ProviderCatalogEntry[];
  readonly fetcher?: typeof fetch;
}
/** Build only on the server. Secrets are captured by adapters and never returned. */
export function createServerProviderRegistry(options: ProviderRegistryOptions): ModelProviderRegistry {
  const registry = new ModelProviderRegistry();
  for (const entry of options.catalog) {
    let adapter: ModelProvider;
    const shared: Partial<ProviderAdapterOptions> = options.fetcher ? { fetcher: options.fetcher } : {};
    if (entry.id === "openai") {
      if (!options.secrets.openaiApiKey?.trim()) continue;
      adapter = new OpenAIChatAdapter({ ...shared, apiKey: options.secrets.openaiApiKey });
    } else {
      if (!options.secrets.geminiApiKey?.trim()) continue;
      adapter = new GeminiGenerateContentAdapter({ ...shared, apiKey: options.secrets.geminiApiKey });
    }
    registry.register({ descriptor: entry, adapter });
  }
  return registry;
}
