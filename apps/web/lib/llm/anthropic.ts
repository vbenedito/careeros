import "server-only";
import { z } from "zod";
import type { LlmProvider, LlmProviderResult, LlmRequest } from "./types";

/**
 * Anthropic adapter (ADR-0016): one endpoint over plain `fetch`, no SDK. Request format checked on
 * 2026-12-26: https://platform.claude.com/docs/en/api/overview (headers) and
 * https://platform.claude.com/docs/en/build-with-claude/structured-outputs/raw-json-schema (output).
 */
export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2026-10-21";

const Tokens = z.int().min(0);
const UsageSchema = z.object({
  usage: z.object({
    input_tokens: Tokens,
    output_tokens: Tokens,
    // Not used by us (no caching), but they are input tokens: counted if they ever appear.
    cache_creation_input_tokens: Tokens.nullish(),
    cache_read_input_tokens: Tokens.nullish(),
  }),
});
const MessageSchema = z.object({
  stop_reason: z.string(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

function requestBody(request: LlmRequest) {
  return {
    model: request.model,
    max_tokens: request.maxOutputTokens,
    // Thinking is on by default on Haiku 5.5 and counts toward max_tokens: it could use all of it.
    // https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide
    thinking: { type: "disabled" },
    system: request.system,
    messages: [{ role: "user", content: request.user }],
    output_config: { format: { type: "json_schema", schema: request.outputSchema } },
  };
}

/** The model's text, or null when it did not finish normally (refusal, max_tokens, …). */
function messageText(body: unknown): string | null {
  const message = MessageSchema.safeParse(body);
  if (!message.success || message.data.stop_reason !== "end_turn") return null;
  const text = message.data.content
    .filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("");
  return text || null;
}

/**
 * DGN-37, DGN-43: the key goes into the `Authorization` header and nowhere else. Caught errors and
 * error bodies are dropped, because they can repeat a header or the input.
 */
export function anthropicProvider(apiKey: string, fetcher: typeof fetch = fetch): LlmProvider {
  return {
    async complete(request, signal): Promise<LlmProviderResult> {
      let res: Response;
      try {
        res = await fetcher(ANTHROPIC_MESSAGES_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "anthropic-version": ANTHROPIC_VERSION,
            "content-type": "application/json",
          },
          body: JSON.stringify(requestBody(request)),
          // A redirect would carry the input, and possibly the key, to another address.
          redirect: "error",
          cache: "no-store",
          signal,
        });
      } catch {
        return { ok: false, code: "network_error", httpStatus: null };
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return { ok: false, code: "http_error", httpStatus: res.status };
      }
      const body: unknown = await res.json().catch(() => null);
      const parsed = UsageSchema.safeParse(body);
      // Without usage the call cannot be counted against the cap, so its text is not used either.
      if (!parsed.success)
        return { ok: false, code: "unreadable_response", httpStatus: res.status };
      const { usage } = parsed.data;
      return {
        ok: true,
        text: messageText(body),
        usage: {
          inputTokens:
            usage.input_tokens +
            (usage.cache_creation_input_tokens ?? 0) +
            (usage.cache_read_input_tokens ?? 0),
          outputTokens: usage.output_tokens,
        },
      };
    },
  };
}
