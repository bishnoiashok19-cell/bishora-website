import type { JsonValue, ModelProvider, ModelRequest, ModelResponse, ModelToolCall } from "./index.js";

export interface ProviderUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
}
export interface ProviderResult extends ModelResponse { readonly usage?: ProviderUsage; }
export interface ProviderAdapterOptions {
  readonly apiKey: string;
  readonly endpoint?: string;
  readonly fetcher?: typeof fetch;
  readonly extraHeaders?: Readonly<Record<string, string>>;
}
export class ProviderRequestError extends Error {
  constructor(readonly provider: "openai" | "gemini", readonly status: number, message: string, readonly retryable: boolean) {
    super(message); this.name = "ProviderRequestError";
  }
}
function positiveInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}
function boundedText(value: unknown, max = 30_000): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}
function retryableStatus(status: number): boolean { return status === 408 || status === 409 || status === 429 || status >= 500; }
function parseToolArguments(value: unknown, provider: "openai" | "gemini"): JsonValue {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try { parsed = JSON.parse(value); } catch {
      throw new ProviderRequestError(provider, 502, "Provider returned malformed tool arguments.", false);
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ProviderRequestError(provider, 502, "Provider tool arguments must be a JSON object.", false);
  }
  return parsed as JsonValue;
}

/** OpenAI Chat Completions adapter. Supply API key only from server-side secret storage. */
export class OpenAIChatAdapter implements ModelProvider {
  private readonly fetcher: typeof fetch;
  private readonly endpoint: string;
  constructor(private readonly options: ProviderAdapterOptions) {
    if (!options.apiKey.trim()) throw new Error("OpenAI API key is required.");
    this.fetcher = options.fetcher ?? fetch;
    this.endpoint = options.endpoint ?? "https://api.openai.com/v1/chat/completions";
    if (new URL(this.endpoint).protocol !== "https:") throw new Error("Provider endpoint must use HTTPS.");
  }
  async generate(request: ModelRequest): Promise<ProviderResult> {
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: { ...this.options.extraHeaders, "Authorization": `Bearer ${this.options.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: request.modelKey,
        messages: request.messages.map((message) => {
          if (message.role === "tool") return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
          if (message.role === "assistant" && message.toolCalls?.length) return {
            role: "assistant", content: message.content || null,
            tool_calls: message.toolCalls.map((call) => ({ id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } })),
          };
          return { role: message.role, content: message.content };
        }),
        max_completion_tokens: request.maxOutputTokens,
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.parameters } })) } : {}),
      }),
      ...(request.signal ? { signal: request.signal } : {}),
    });
    if (!response.ok) throw new ProviderRequestError("openai", response.status, "OpenAI request failed.", retryableStatus(response.status));
    const body: unknown = await response.json();
    const data = body as { choices?: Array<{ message?: { content?: unknown; tool_calls?: Array<{ id?: unknown; function?: { name?: unknown; arguments?: unknown } }> }; finish_reason?: string }>; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown } };
    const choice = data.choices?.[0];
    if (!choice?.message) throw new ProviderRequestError("openai", 502, "OpenAI returned an invalid response.", false);
    const text = boundedText(choice.message.content);
    const toolCalls: ModelToolCall[] = (choice.message.tool_calls ?? []).map((call) => {
      if (typeof call.id !== "string" || typeof call.function?.name !== "string") throw new ProviderRequestError("openai", 502, "OpenAI returned an invalid tool call.", false);
      return { id: call.id, name: call.function.name, arguments: parseToolArguments(call.function.arguments, "openai") };
    });
    if (!text && !toolCalls.length) throw new ProviderRequestError("openai", 502, "OpenAI returned an empty response.", false);
    const inputTokens = positiveInt(data.usage?.prompt_tokens), outputTokens = positiveInt(data.usage?.completion_tokens);
    if (inputTokens === undefined || outputTokens === undefined) throw new ProviderRequestError("openai", 502, "OpenAI usage data is missing; metered execution cannot continue.", false);
    return {
      text,
      finishReason: choice.finish_reason === "length" ? "length" : choice.finish_reason === "content_filter" ? "refusal" : "stop",
      ...(inputTokens !== undefined && outputTokens !== undefined ? { usage: { inputTokens, outputTokens, totalTokens: positiveInt(data.usage?.total_tokens) ?? inputTokens + outputTokens } } : {}),
      ...(toolCalls.length ? { toolCalls } : {}),
    };
  }
}

/** Gemini generateContent REST adapter; key remains server-side and is sent in a header. */
export class GeminiGenerateContentAdapter implements ModelProvider {
  private readonly fetcher: typeof fetch;
  private readonly endpoint: string;
  constructor(private readonly options: ProviderAdapterOptions) {
    if (!options.apiKey.trim()) throw new Error("Gemini API key is required.");
    this.fetcher = options.fetcher ?? fetch;
    this.endpoint = options.endpoint ?? "https://generativelanguage.googleapis.com/v1beta/models";
    if (new URL(this.endpoint).protocol !== "https:") throw new Error("Provider endpoint must use HTTPS.");
  }
  async generate(request: ModelRequest): Promise<ProviderResult> {
    const model = encodeURIComponent(request.modelKey);
    const response = await this.fetcher(`${this.endpoint}/${model}:generateContent`, {
      method: "POST",
      headers: { ...this.options.extraHeaders, "x-goog-api-key": this.options.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n") }] },
        contents: request.messages.filter((m) => m.role !== "system").map((m) => {
          if (m.role === "tool") return { role: "function", parts: [{ functionResponse: { name: m.name ?? "tool", response: { result: m.content } } }] };
          const calls = m.toolCalls?.map((call) => ({ functionCall: { name: call.name, args: call.arguments } })) ?? [];
          return { role: m.role === "assistant" ? "model" : "user", parts: [...(m.content ? [{ text: m.content }] : []), ...calls] };
        }),
        ...(request.tools?.length ? { tools: [{ functionDeclarations: request.tools.map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters })) }] } : {}),
        generationConfig: { maxOutputTokens: request.maxOutputTokens, ...(request.temperature !== undefined ? { temperature: request.temperature } : {}) },
      }),
      ...(request.signal ? { signal: request.signal } : {}),
    });
    if (!response.ok) throw new ProviderRequestError("gemini", response.status, "Gemini request failed.", retryableStatus(response.status));
    const body: unknown = await response.json();
    const data = body as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown; functionCall?: { name?: unknown; args?: unknown } }> }; finishReason?: string }>; usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown; totalTokenCount?: unknown } };
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const text = parts.map((part) => boundedText(part.text)).join("");
    const toolCalls: ModelToolCall[] = parts.flatMap((part, index) => {
      const call = part.functionCall;
      if (!call) return [];
      if (typeof call.name !== "string") throw new ProviderRequestError("gemini", 502, "Gemini returned an invalid function call.", false);
      return [{ id: `gemini_${index}`, name: call.name, arguments: parseToolArguments(call.args, "gemini") }];
    });
    if (!candidate || (!text && !toolCalls.length)) throw new ProviderRequestError("gemini", 502, "Gemini returned an empty or invalid response.", false);
    const inputTokens = positiveInt(data.usageMetadata?.promptTokenCount), outputTokens = positiveInt(data.usageMetadata?.candidatesTokenCount);
    if (inputTokens === undefined || outputTokens === undefined) throw new ProviderRequestError("gemini", 502, "Gemini usage data is missing; metered execution cannot continue.", false);
    return {
      text,
      finishReason: candidate.finishReason === "MAX_TOKENS" ? "length" : candidate.finishReason === "SAFETY" ? "refusal" : "stop",
      ...(inputTokens !== undefined && outputTokens !== undefined ? { usage: { inputTokens, outputTokens, totalTokens: positiveInt(data.usageMetadata?.totalTokenCount) ?? inputTokens + outputTokens } } : {}),
      ...(toolCalls.length ? { toolCalls } : {}),
    };
  }
}
