import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { anthropicProvider } from "./anthropic";
import { LLM_TASKS } from "./tasks";
import type { LlmRequest } from "./types";

const KEY = "test-key-not-real";
const request: LlmRequest = {
  model: "claude-haiku-5-5",
  system: "fixed prompt",
  user: "marked data",
  outputSchema: LLM_TASKS.weekly_summary.outputJsonSchema,
  maxOutputTokens: 300,
};
const TEXT = '{"paragraph":"Hi"}';
const message = (over: object = {}) => ({
  type: "message",
  stop_reason: "end_turn",
  content: [{ type: "text", text: TEXT }],
  usage: { input_tokens: 12, output_tokens: 6 },
  ...over,
});

const call = async (response: () => Response | Promise<Response>) => {
  const fetcher = vi.fn<typeof fetch>(async () => response());
  const signal = new AbortController().signal;
  const result = await anthropicProvider(KEY, fetcher).complete(request, signal);
  return { result, fetcher, signal };
};
const reply = (body: unknown, status = 200) => call(() => Response.json(body, { status }));

afterEach(() => vi.restoreAllMocks());

describe("Anthropic adapter (DGN-37, DGN-38, DGN-39, DGN-43)", () => {
  it("DGN-38 DGN-39 one POST to the Messages API: fixed fields, no tools, redirects refused", async () => {
    const { fetcher, signal } = await reply(message());
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init).toMatchObject({ method: "POST", redirect: "error", cache: "no-store" });
    expect(init.signal).toBe(signal);
    expect(init.headers).toEqual({
      Authorization: `Bearer ${KEY}`,
      "anthropic-version": "2026-10-21",
      "content-type": "application/json",
    });
    expect(JSON.parse(init.body as string)).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 300,
      thinking: { type: "disabled" },
      system: "fixed prompt",
      messages: [{ role: "user", content: "marked data" }],
      output_config: {
        format: {
          type: "json_schema",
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

  it("DGN-38 returns the text and the usage, with cache tokens counted as input", async () => {
    expect((await reply(message())).result).toEqual({
      ok: true,
      text: TEXT,
      usage: { inputTokens: 12, outputTokens: 6 },
    });
    const usage = {
      input_tokens: 12,
      output_tokens: 6,
      cache_creation_input_tokens: 3,
      cache_read_input_tokens: null,
    };
    expect((await reply(message({ usage }))).result).toMatchObject({
      usage: { inputTokens: 15, outputTokens: 6 },
    });
  });

  it("DGN-42 an unfinished or unusable answer has no text but keeps its usage", async () => {
    for (const over of [
      { stop_reason: "refusal", content: [] },
      { stop_reason: "max_tokens" },
      { stop_reason: "schema_enforcement_failed" },
      { stop_reason: null },
      { content: [] },
      { content: "text" },
      { content: [{ type: "tool_use", id: "x" }] },
    ])
      expect((await reply(message(over))).result, JSON.stringify(over)).toEqual({
        ok: true,
        text: null,
        usage: { inputTokens: 12, outputTokens: 6 },
      });
  });

  it("DGN-43 an HTTP error keeps the status only; the body is dropped; no retry", async () => {
    for (const status of [400, 401, 429, 500, 529]) {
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
    expect((await reply(message({ usage: undefined }))).result).toEqual(bad);
    expect(
      (await reply(message({ usage: { input_tokens: -1, output_tokens: 1 } }))).result,
    ).toEqual(bad);
  });
});
