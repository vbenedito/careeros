import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  sameOrigin: true,
  user: { id: "u1" } as { id: string } | null,
  error: null as { code: string; message: string } | null,
  calls: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/origin", () => ({ isSameOrigin: () => state.sameOrigin }));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentUser: async () => state.user,
  createClient: async () => ({
    rpc: async (...args: unknown[]) => {
      state.calls.push(args);
      return { error: state.error, status: state.error ? 400 : 204 };
    },
  }),
}));

import { PUT } from "./route";

const put = (body: unknown) =>
  PUT(
    new Request("http://x/api/settings/diagnosis-goal", {
      method: "PUT",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, "error").mockImplementation((line) => {
    logged.push(String(line));
  });
  vi.stubEnv("DIAGNOSIS_ENABLED", "true");
  Object.assign(state, { sameOrigin: true, user: { id: "u1" }, error: null, calls: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("PUT /api/settings/diagnosis-goal", () => {
  it("DGN-49 stores the goal through set_diagnosis_goal and answers it", async () => {
    const res = await put({ goal: 50 });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ goal: 50 });
    expect(state.calls).toEqual([["set_diagnosis_goal", { p_goal: 50 }]]);
  });

  it("SEC-08 AUTH-03 another origin is 403 and no session is 401, before anything runs", async () => {
    state.sameOrigin = false;
    expect((await put({ goal: 50 })).status).toBe(403);
    state.sameOrigin = true;
    state.user = null;
    expect((await put({ goal: 50 })).status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  it.each(["not json", { goal: 9 }, { goal: 101 }, { goal: 20.5 }, { goal: "20" }, {}, null])(
    "DGN-49 refuses %j with 400 and writes nothing",
    async (body) => {
      expect((await put(body)).status).toBe(400);
      expect(state.calls).toEqual([]);
    },
  );

  it.each([
    ["PT401", 401],
    ["22023", 400],
    ["XX000", 500],
  ])("DGN-49 DGN-43 a database error %s is %i, and no message is logged", async (code, status) => {
    state.error = { code, message: "zz-secret" };
    expect((await put({ goal: 50 })).status).toBe(status);
    expect(logged.join()).not.toContain("zz-secret");
  });
});

describe("DGN-56 release switch", () => {
  it("DGN-56 off: 404 before anything else, and nothing is written", async () => {
    vi.stubEnv("DIAGNOSIS_ENABLED", "false");
    state.sameOrigin = false;
    state.user = null;
    const response = await put({ goal: 30 });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "NOT_FOUND" });
    expect(state.calls).toEqual([]);
  });
});
