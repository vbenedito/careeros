import "server-only";
import { z } from "zod";
import type { LlmProvider, LlmProviderResult, LlmRequest } from "./types";

/**
 * OpenAI adapter (ADR-0016, DGN-57): one endpoint over plain `fetch`, no SDK. Request and response
 * checked on 2026-12-29:
 * https://developers.openai.com/api/reference/resources/responses/methods/create and
 * https://developers.openai.com/api/docs/guides/structured-outputs
 */
export const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";

const Tokens = z.int().min(0);
/** `input_tokens` already includes the cached ones, and `output_tokens` the reasoning ones. */
const UsageSchema = z.object({
  usage: z.object({ input_tokens: Tokens, output_tokens: Tokens }),
});
const ResponseSchema = z.object({
  status: z.string(),
  output: z.array(
    z.object({
      type: z.string(),
      content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
    }),
  ),
});

function requestBody(request: LlmRequest) {
  return {
    model: request.model,
    instructions: request.system,
    input: [{ role: "user", content: request.user }],
    max_output_tokens: request.maxOutputTokens,
    // Reasoning is on by default and counts toward max_output_tokens: it could use all of it.
    reasoning: { effort: "none" },
    // On by default: OpenAI would keep the answer for 30 days to be read again. We never do.
    store: false,
    text: {
      format: { type: "json_schema", name: "answer", strict: true, schema: request.outputSchema },
    },
  };
}

/** The model's text, or null when it did not finish normally (refusal, cut short, …). */
function responseText(body: unknown): string | null {
  const response = ResponseSchema.safeParse(body);
  if (!response.success || response.data.status !== "completed") return null;
  const parts = response.data.output
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? []);
  if (parts.some((part) => part.type !== "output_text")) return null;
  return parts.map((part) => part.text ?? "").join("") || null;
}

/**
 * DGN-37, DGN-43: the key goes into the `Authorization` header and nowhere else. Caught errors and
 * error bodies are dropped, because they can repeat a header or the input.
 */
export function openaiProvider(apiKey: string, fetcher: typeof fetch = fetch): LlmProvider {
  return {
    async complete(request, signal): Promise<LlmProviderResult> {
      let res: Response;
      try {
        res = await fetcher(OPENAI_RESPONSES_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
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
      const { input_tokens: inputTokens, output_tokens: outputTokens } = parsed.data.usage;
      return { ok: true, text: responseText(body), usage: { inputTokens, outputTokens } };
    },
  };
}
