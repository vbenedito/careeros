import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { openaiProvider } from "./openai";
import { LLM_TASKS } from "./tasks";
import type { LlmRequest } from "./types";

const KEY = "test-key-not-real";
const request: LlmRequest = {
  model: "gpt-6-luna",
  system: "fixed prompt",
  user: "marked data",
  outputSchema: LLM_TASKS.weekly_summary.outputJsonSchema,
  maxOutputTokens: 300,
};
const TEXT = '{"paragraph":"Hi"}';
const message = (content: unknown) => ({
  type: "message",
  status: "completed",
  role: "assistant",
  content,
});
const TEXT_PART = { type: "output_text", text: TEXT, annotations: [] };
const response = (over: object = {}) => ({
  object: "response",
  status: "completed",
  incomplete_details: null,
  output: [message([TEXT_PART])],
  usage: {
    input_tokens: 12,
    input_tokens_details: { cached_tokens: 5, cache_write_tokens: 3 },
    output_tokens: 6,
    output_tokens_details: { reasoning_tokens: 0 },
    total_tokens: 18,
  },
  ...over,
});

const call = async (answer: () => Response | Promise<Response>) => {
  const fetcher = vi.fn<typeof fetch>(async () => answer());
  const signal = new AbortController().signal;
  const result = await openaiProvider(KEY, fetcher).complete(request, signal);
  return { result, fetcher, signal };
};
const reply = (body: unknown, status = 200) => call(() => Response.json(body, { status }));

afterEach(() => vi.restoreAllMocks());

describe("OpenAI adapter (DGN-37, DGN-38, DGN-39, DGN-43, DGN-57)", () => {
  it("DGN-57 DGN-39 one POST to the Responses API: not stored, no reasoning, no tools, no redirects", async () => {
    const { fetcher, signal } = await reply(response());
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init).toMatchObject({ method: "POST", redirect: "error", cache: "no-store" });
    expect(init.signal).toBe(signal);
    expect(init.headers).toEqual({
      Authorization: `Bearer ${KEY}`,
      "content-type": "application/json",
    });
    expect(JSON.parse(init.body as string)).toEqual({
      model: "gpt-6-luna",
      instructions: "fixed prompt",
      input: [{ role: "user", content: "marked data" }],
      max_output_tokens: 300,
      reasoning: { effort: "none" },
      store: false,
      text: {
        format: {
          type: "json_schema",
          name: "answer",
          strict: true,
          schema: {
            type: "object",
            properties: { paragraph: { type: "string" } },
            required: ["paragraph"],
            additionalProperties: false,
          },
        },
      },
    });
    expect(url + init.body).not.toContain(KEY);
  });

  it("DGN-57 returns the text and the usage; cached tokens are already inside the input", async () => {
    const good = { ok: true, text: TEXT, usage: { inputTokens: 12, outputTokens: 6 } };
    expect((await reply(response())).result).toEqual(good);
    // Other output items are not the answer.
    const output = [{ type: "reasoning", summary: [] }, message([TEXT_PART])];
    expect((await reply(response({ output }))).result).toEqual(good);
  });

  it("DGN-42 an unfinished, refused or unusable answer has no text but keeps its usage", async () => {
    for (const over of [
      { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } },
      { status: "failed", output: [] },
      { status: null },
      { output: [] },
      { output: "text" },
      { output: [message([{ type: "refusal", refusal: "No." }])] },
      { output: [message([TEXT_PART, { type: "refusal", refusal: "No." }])] },
      { output: [message([])] },
      { output: [{ type: "function_call", name: "x" }] },
    ])
      expect((await reply(response(over))).result, JSON.stringify(over)).toEqual({
        ok: true,
        text: null,
        usage: { inputTokens: 12, outputTokens: 6 },
      });
  });

  it("DGN-43 an HTTP error keeps the status only; the body is dropped; no retry", async () => {
    for (const status of [400, 401, 429, 500, 503]) {
      const { result, fetcher } = await reply({ error: { message: `leak ${KEY}` } }, status);
      expect(result).toEqual({ ok: false, code: "http_error", httpStatus: status });
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });

  it("DGN-43 a thrown fetch error is dropped", async () => {
    const { result } = await call(() => Promise.reject(new TypeError(`bad header ${KEY}`)));
    expect(result).toEqual({ ok: false, code: "network_error", httpStatus: null });
  });

  it("DGN-41 a 200 without usable usage is an error: it could not be counted", async () => {
    const bad = { ok: false, code: "unreadable_response", httpStatus: 200 };
    expect((await call(() => new Response("<html>"))).result).toEqual(bad);
    expect((await reply(response({ usage: null }))).result).toEqual(bad);
    expect(
      (await reply(response({ usage: { input_tokens: -1, output_tokens: 1 } }))).result,
    ).toEqual(bad);
  });
});
