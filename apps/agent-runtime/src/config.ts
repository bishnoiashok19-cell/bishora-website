/**
 * Explicit runtime configuration.
 *
 * The host application is responsible for reading environment variables and
 * supplying validated values. No secrets or process-global access live here.
 */
export interface AgentRuntimeFeatureFlags {
  readonly modelExecution: boolean;
  readonly toolExecution: boolean;
  readonly knowledgeRetrieval: boolean;
  readonly humanHandoff: boolean;
  readonly externalActions: boolean;
}

export interface AgentRuntimeConfig {
  readonly environment: "development" | "test" | "staging" | "production";
  readonly maxInputCharacters: number;
  readonly maxOutputTokens: number;
  readonly modelTimeoutMs: number;
  readonly toolTimeoutMs: number;
  readonly featureFlags: AgentRuntimeFeatureFlags;
}

export type AgentRuntimeConfigInput = Partial<Omit<AgentRuntimeConfig, "featureFlags">> & {
  readonly featureFlags?: Partial<AgentRuntimeFeatureFlags>;
};

const DEFAULT_FLAGS: AgentRuntimeFeatureFlags = Object.freeze({
  modelExecution: false,
  toolExecution: false,
  knowledgeRetrieval: false,
  humanHandoff: false,
  externalActions: false,
});

function boundedInteger(
  name: string,
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved < min || resolved > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return resolved;
}

export function createAgentRuntimeConfig(
  input: AgentRuntimeConfigInput = {},
): AgentRuntimeConfig {
  const environment = input.environment ?? "development";
  if (!["development", "test", "staging", "production"].includes(environment)) {
    throw new Error("Unsupported runtime environment.");
  }

  const featureFlags = Object.freeze({
    ...DEFAULT_FLAGS,
    ...input.featureFlags,
  });

  // External side effects stay disabled unless both execution layers are enabled.
  if (featureFlags.externalActions && (!featureFlags.toolExecution || !featureFlags.modelExecution)) {
    throw new Error("externalActions requires modelExecution and toolExecution.");
  }

  return Object.freeze({
    environment,
    maxInputCharacters: boundedInteger("maxInputCharacters", input.maxInputCharacters, 4_000, 1, 20_000),
    maxOutputTokens: boundedInteger("maxOutputTokens", input.maxOutputTokens, 600, 1, 8_000),
    modelTimeoutMs: boundedInteger("modelTimeoutMs", input.modelTimeoutMs, 15_000, 500, 60_000),
    toolTimeoutMs: boundedInteger("toolTimeoutMs", input.toolTimeoutMs, 5_000, 100, 30_000),
    featureFlags,
  });
}
