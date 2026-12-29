import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { WeeklySummaryReplySchema } from "@careeros/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDatabase, USER } from "@/lib/diagnosis/fixtures";
import { ROUTE_MAX_MS } from "@/lib/diagnosis/weekly-summary";

const state = vi.hoisted(() => ({
  sameOrigin: true,
  user: null as { id: string } | null,
  db: null as unknown,
  tz: undefined as string | undefined,
  calls: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "tz" && state.tz ? { value: state.tz } : undefined),
  }),
}));
vi.mock("@/lib/security/origin", () => ({ isSameOrigin: () => state.sameOrigin }));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentUser: async () => state.user,
  createClient: async () => state.db,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => state.db }));
vi.mock("@/lib/llm", () => ({
  databaseLlmCallStore: () => "store",
  generate: async (...args: unknown[]) => {
    state.calls.push(args);
    return { ok: true, output: { paragraph: "Focus." }, model: "model-1" };
  },
}));

import { maxDuration, POST } from "./route";

let db: FakeDatabase;
const post = () => POST(new Request("http://x/api/diagnosis/summary", { method: "POST" }));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("AI_ENABLED", "true");
  vi.stubEnv("DIAGNOSIS_ENABLED", "true");
  db = new FakeDatabase();
  Object.assign(state, {
    sameOrigin: true,
    user: { id: USER },
    db: db.client,
    tz: undefined,
    calls: [],
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/diagnosis/summary", () => {
  it("SEC-08 AUTH-03 another origin is 403 and no session is 401, before anything runs", async () => {
    state.sameOrigin = false;
    expect((await post()).status).toBe(403);
    state.sameOrigin = true;
    state.user = null;
    expect((await post()).status).toBe(401);
    expect(db.requests).toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it("DGN-28 DGN-38 writes the paragraph with the one task, for the session's user", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(WeeklySummaryReplySchema.parse(await res.json())).toMatchObject({
      status: "ready",
      paragraph: "Focus.",
    });
    expect(state.calls).toEqual([
      [
        "weekly_summary",
        expect.any(Object),
        { userId: USER, store: "store", beforeCall: expect.any(Function) },
      ],
    ]);
    const begin = db.requests.find((r) => r.name === "begin_weekly_summary");
    expect(begin?.body).toEqual({ p_user_id: USER, p_provider: "anthropic" });
  });

  it("DASH-07 the time zone comes from the tz cookie, and an invalid one is UTC", async () => {
    for (const [cookie, zone] of [
      ["America/Sao_Paulo", "America/Sao_Paulo"],
      ["Mars/Olympus", "UTC"],
      [undefined, "UTC"],
    ] as const) {
      state.tz = cookie;
      db = new FakeDatabase();
      state.db = db.client;
      await post();
      const read = db.requests.find((r) => r.name === "get_problem_last_days");
      expect(read?.body).toEqual({ p_tz: zone });
    }
  });

  it("DGN-35 a failure is 200 with a typed outcome", async () => {
    db.failures.begin_weekly_summary = ["network"];
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "unavailable" });
  });

  it("DGN-30 DATA-22 the route cannot outlive the lease of its claim", () => {
    const migration = resolve(
      import.meta.dirname,
      "../../../../../../supabase/migrations/20261227100000_weekly_summary.sql",
    );
    const lease = /started_at \+ interval '(\d+) seconds'/.exec(readFileSync(migration, "utf8"));
    expect(Number(lease?.[1])).toBeGreaterThan(maxDuration);
    // The flow plans its last start with the same limit.
    expect(ROUTE_MAX_MS).toBe(maxDuration * 1000);
  });
});

describe("DGN-56 release switch", () => {
  it("DGN-56 off: 404, no database request and no provider call", async () => {
    vi.stubEnv("DIAGNOSIS_ENABLED", "");
    const response = await post();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "NOT_FOUND" });
    expect(db.requests).toEqual([]);
    expect(state.calls).toEqual([]);
  });
});
