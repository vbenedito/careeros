/** Types of the LLM stack (ADR-0016). Types only: nothing here reaches a bundle. */

export type LlmUsage = { inputTokens: number; outputTokens: number };

/** What `generate` hands to a provider. No tools field exists: the model can only return text (DGN-39). */
export interface LlmRequest {
  model: string;
  system: string;
  user: string;
  /** JSON Schema of the output, for the provider's structured output mode. */
  outputSchema: Record<string, unknown>;
  maxOutputTokens: number;
}

/**
 * A provider's answer. It carries no provider error text, so none can be logged (DGN-43).
 * `text: null` = the model answered but the answer is unusable (refused, cut short, no text).
 */
export type LlmProviderResult =
  | { ok: true; text: string | null; usage: LlmUsage }
  | {
      ok: false;
      code: "http_error" | "network_error" | "unreadable_response";
      httpStatus: number | null;
    };

/** One provider (Anthropic or OpenAI). Makes one attempt, never retries, and stops when `signal` aborts. */
export interface LlmProvider {
  complete(request: LlmRequest, signal: AbortSignal): Promise<LlmProviderResult>;
}

/** DGN-42, DATA-24: the `status` values of `ai_calls`. */
export type LlmCallStatus = "ok" | "error" | "timeout" | "invalid_output" | "refused_by_cap";

/** DGN-42: all that is kept about a call. Never the prompt, the input or the output. */
export interface LlmCallRecord {
  userId: string;
  task: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: LlmCallStatus;
}

/** Call metadata store (DGN-41, DGN-42). The database version uses `ai_calls` (DATA-24, #320). */
export interface LlmCallStore {
  /** Token sums per model, over all users, of the calls created at or after `since`. */
  tokensSince(since: Date): Promise<Array<{ model: string } & LlmUsage>>;
  record(call: LlmCallRecord): Promise<void>;
}
