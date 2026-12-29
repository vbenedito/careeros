import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  sameOrigin: true,
  user: { id: "u1" } as { id: string } | null,
  calls: [] as unknown[],
  reply: { error: null } as { error: unknown; status?: number },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/origin", () => ({ isSameOrigin: () => state.sameOrigin }));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentUser: async () => state.user,
  createClient: async () => ({
    rpc: async (...args: unknown[]) => {
      state.calls.push(args);
      return state.reply;
    },
  }),
}));

import { DELETE, POST } from "./route";

const request = (method: string, body: unknown) =>
  new Request("http://x/api/ai/notice", {
    method,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const post = (body: unknown = { feature: "weekly_summary", provider: "openai" }) =>
  POST(request("POST", body));
const off = (body: unknown = { feature: "weekly_summary" }) => DELETE(request("DELETE", body));
let logged: string[] = [];

beforeEach(() => {
  logged = [];
  vi.stubEnv("DIAGNOSIS_ENABLED", "true");
  vi.spyOn(console, "error").mockImplementation((line) => {
    logged.push(String(line));
  });
  Object.assign(state, {
    sameOrigin: true,
    user: { id: "u1" },
    calls: [],
    reply: { error: null },
  });
});

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/ai/notice", () => {
  it("SEC-08 AUTH-03 another origin is 403 and no session is 401, before anything runs", async () => {
    state.sameOrigin = false;
    expect((await post()).status).toBe(403);
    state.sameOrigin = true;
    state.user = null;
    expect((await post()).status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  it("DGN-31 Continue stores the acceptance and sends nothing to the provider", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ accepted: true });
    // DGN-57: the provider the user read about, not the one in use (Anthropic here).
    expect(state.calls).toEqual([
      ["accept_ai_notice", { p_feature: "weekly_summary", p_provider: "openai" }],
    ]);
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRestore();
  });

  it("DGN-31 SEC-10 a wrong body is 400 and reaches no database", async () => {
    for (const body of [
      "x",
      {},
      { feature: "weekly_summary" },
      { feature: "weekly_summary", provider: "someone" },
      { feature: "code_review", provider: "openai" },
      { feature: "weekly_summary", provider: "openai", userId: "u2" },
    ]) {
      expect((await post(body)).status).toBe(400);
    }
    expect(state.calls).toEqual([]);
  });

  it("DGN-43 a database error maps to a status, and its message is not logged", async () => {
    state.reply = { error: { code: "PT401", message: "boom" }, status: 401 };
    expect((await post()).status).toBe(401);
    state.reply = { error: { code: "XX000", message: "boom" }, status: 500 };
    expect((await post()).status).toBe(500);
    expect(logged.map((l) => JSON.parse(l))).toEqual([
      { level: "error", event: "ai.notice_failed", code: "XX000", status: 500 },
    ]);
  });
});

describe("DELETE /api/ai/notice", () => {
  it("SEC-08 AUTH-03 another origin is 403 and no session is 401, before anything runs", async () => {
    state.sameOrigin = false;
    expect((await off()).status).toBe(403);
    state.sameOrigin = true;
    state.user = null;
    expect((await off()).status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  it("DGN-36 DATA-23 the switch off deletes the notice and the paragraph in one call", async () => {
    const res = await off();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ accepted: false });
    expect(state.calls).toEqual([["turn_off_weekly_summary"]]);
  });

  it("DGN-36 SEC-10 a wrong body is 400 and reaches no database", async () => {
    for (const body of [
      "x",
      {},
      { feature: "code_review" },
      { feature: "weekly_summary", userId: "u2" },
    ]) {
      expect((await off(body)).status).toBe(400);
    }
    expect(state.calls).toEqual([]);
  });

  it("DGN-36 DGN-43 a database error maps to a status, and nothing of the body is logged", async () => {
    state.reply = { error: { code: "PT401", message: "boom" }, status: 401 };
    expect((await off()).status).toBe(401);
    state.reply = { error: { code: "XX000", message: "boom" }, status: 500 };
    expect((await off()).status).toBe(500);
    expect(logged.map((l) => JSON.parse(l))).toEqual([
      { level: "error", event: "ai.notice_off_failed", code: "XX000", status: 500 },
    ]);
  });
});

describe("DGN-56 release switch", () => {
  it("DGN-56 off: Continue answers 404 and stores nothing", async () => {
    vi.stubEnv("DIAGNOSIS_ENABLED", "");
    const res = await post();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "NOT_FOUND" });
    expect(state.calls).toEqual([]);
  });

  it("DGN-56 DGN-36 off: DELETE still turns the summary off", async () => {
    vi.stubEnv("DIAGNOSIS_ENABLED", "");
    const res = await off();
    expect(res.status).toBe(200);
    expect(state.calls).toEqual([["turn_off_weekly_summary"]]);
  });
});
