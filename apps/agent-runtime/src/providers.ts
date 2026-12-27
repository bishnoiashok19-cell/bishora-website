import type { ModelProvider } from "./index.js";

export type ModelProviderId = "openai" | "gemini" | (string & {});

export interface ModelDescriptor {
  readonly key: string;
  readonly displayName: string;
  readonly inputTokenLimit: number;
  readonly outputTokenLimit: number;
  readonly enabled: boolean;
}

export interface ModelProviderDescriptor {
  readonly id: ModelProviderId;
  readonly displayName: string;
  readonly models: readonly ModelDescriptor[];
}

export interface RegisteredModelProvider {
  readonly descriptor: ModelProviderDescriptor;
  readonly adapter: ModelProvider;
}

export class ModelProviderRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelProviderRegistryError";
  }
}

/**
 * Server-side provider registry. It stores adapter instances and public model
 * capabilities only; API keys and tenant-supplied provider endpoints do not
 * belong in this registry or in browser configuration.
 */
export class ModelProviderRegistry {
  private readonly providers = new Map<string, RegisteredModelProvider>();

  register(entry: RegisteredModelProvider): void {
    const id = entry.descriptor.id.trim().toLowerCase();
    if (!id) throw new ModelProviderRegistryError("Provider ID is required.");
    if (this.providers.has(id)) {
      throw new ModelProviderRegistryError(`Provider is already registered: ${id}`);
    }
    if (!entry.descriptor.displayName.trim()) {
      throw new ModelProviderRegistryError("Provider display name is required.");
    }
    if (entry.descriptor.models.length === 0) {
      throw new ModelProviderRegistryError("At least one model must be declared.");
    }

    const modelKeys = new Set<string>();
    for (const model of entry.descriptor.models) {
      if (!model.key.trim() || modelKeys.has(model.key)) {
        throw new ModelProviderRegistryError("Model keys must be non-empty and unique per provider.");
      }
      if (!Number.isInteger(model.inputTokenLimit) || model.inputTokenLimit < 1 ||
          !Number.isInteger(model.outputTokenLimit) || model.outputTokenLimit < 1) {
        throw new ModelProviderRegistryError("Model token limits must be positive integers.");
      }
      modelKeys.add(model.key);
    }

    const descriptor = Object.freeze({
      ...entry.descriptor,
      id,
      models: Object.freeze(entry.descriptor.models.map((model) => Object.freeze({ ...model }))),
    });
    this.providers.set(id, Object.freeze({ descriptor, adapter: entry.adapter }));
  }

  get(providerId: string): RegisteredModelProvider | undefined {
    return this.providers.get(providerId.trim().toLowerCase());
  }

  listEnabled(): readonly ModelProviderDescriptor[] {
    return Object.freeze(
      [...this.providers.values()]
        .map(({ descriptor }) => descriptor)
        .filter((descriptor) => descriptor.models.some((model) => model.enabled)),
    );
  }

  resolve(providerId: string, modelKey: string): RegisteredModelProvider {
    const provider = this.get(providerId);
    if (!provider) throw new ModelProviderRegistryError("Requested model provider is not registered.");
    const model = provider.descriptor.models.find((candidate) => candidate.key === modelKey);
    if (!model || !model.enabled) {
      throw new ModelProviderRegistryError("Requested model is unavailable or disabled.");
    }
    return provider;
  }
}
