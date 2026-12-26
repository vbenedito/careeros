import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { createAdminClient } from "@/lib/supabase/admin";
import { monthCostUsd } from "./spend";
import { databaseLlmCallStore } from "./store";
import type { LlmCallRecord, LlmCallStatus } from "./types";

vi.mock("server-only", () => ({}));

type Reply = { data: unknown; error: { message: string } | null };

/** Records what reaches Supabase and answers with `reply`. */
function fakeClient(reply: Reply) {
  const sent: unknown[] = [];
  const client = {
    rpc: async (name: string, args: unknown) => {
      sent.push(["rpc", name, args]);
      return reply;
    },
    from: (table: string) => ({
      insert: async (row: unknown) => {
        sent.push(["insert", table, row]);
        return reply;
      },
    }),
  };
  const store = databaseLlmCallStore(
    () => client as unknown as ReturnType<typeof createAdminClient>,
  );
  return { sent, store };
}

const NOW = new Date("2026-12-26T15:00:00Z");
const CALL: LlmCallRecord = {
  userId: "00000000-0000-4000-8000-0000000000a1",
  task: "weekly_summary",
  model: "claude-haiku-5-5",
  inputTokens: 700,
  outputTokens: 80,
  latencyMs: 900,
  status: "ok",
};

describe("the ai_calls store (DATA-24)", () => {
  it("DGN-41 reads the token sums per model since the given time", async () => {
    const { sent, store } = fakeClient({
      data: [{ model: "claude-haiku-5-5", input_tokens: 700, output_tokens: 80 }],
      error: null,
    });
    await expect(store.tokensSince(new Date("2026-12-01T00:00:00Z"))).resolves.toEqual([
      { model: "claude-haiku-5-5", inputTokens: 700, outputTokens: 80 },
    ]);
    expect(sent).toEqual([["rpc", "get_ai_usage_since", { p_since: "2026-12-01T00:00:00.000Z" }]]);
  });

  it("DGN-41 a month without calls costs 0", async () => {
    const { store } = fakeClient({ data: [], error: null });
    await expect(monthCostUsd(store, NOW)).resolves.toBe(0);
  });

  it.each<[string, Reply]>([
    ["an error", { data: null, error: { message: "secret detail" } }],
    ["no data", { data: null, error: null }],
    ["a row without its sums", { data: [{ model: "claude-haiku-5-5" }], error: null }],
  ])("DGN-41 %s means the cost is unknown, so no call is made", async (_, reply) => {
    await expect(monthCostUsd(fakeClient(reply).store, NOW)).resolves.toBeNull();
  });

  it("DGN-41 a missing secret key means the cost is unknown", async () => {
    const store = databaseLlmCallStore(() => {
      throw new Error("Missing environment variable");
    });
    await expect(monthCostUsd(store, NOW)).resolves.toBeNull();
    await expect(store.record(CALL)).rejects.toThrow();
  });

  it("DGN-42 stores the metadata columns and nothing else", async () => {
    const { sent, store } = fakeClient({ data: null, error: null });
    // An extra field on the record (a prompt, an output) must not reach the table.
    await store.record({ ...CALL, output: "text" } as LlmCallRecord);
    expect(sent).toEqual([
      [
        "insert",
        "ai_calls",
        {
          user_id: CALL.userId,
          task: "weekly_summary",
          model: "claude-haiku-5-5",
          input_tokens: 700,
          output_tokens: 80,
          latency_ms: 900,
          status: "ok",
        },
      ],
    ]);
  });

  it("DGN-43 a failure rejects without the database's text, which can hold row values", async () => {
    const { store } = fakeClient({ data: null, error: { message: "secret detail" } });
    await expect(store.record(CALL)).rejects.toThrow(/^ai_calls insert failed$/);
    await expect(store.tokensSince(NOW)).rejects.toThrow(/^ai_calls read failed$/);
  });

  it("DATA-24 DGN-42 the statuses of the table equal LlmCallStatus", () => {
    // Typed as a full record: a status added to the type fails the build here.
    const statuses: Record<LlmCallStatus, true> = {
      ok: true,
      error: true,
      timeout: true,
      invalid_output: true,
      refused_by_cap: true,
    };
    const sql = readFileSync(
      resolve(import.meta.dirname, "../../../../supabase/migrations/20261226100000_diagnosis.sql"),
      "utf8",
    );
    const list = /ai_calls_status_check check \(\s*status in \(([^)]+)\)/.exec(sql)?.[1] ?? "";
    expect([...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()).toEqual(
      Object.keys(statuses).sort(),
    );
  });
});
