import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fakeDatabase,
  fakeFetch,
  profileReply,
  recentReply,
  reply,
  USERNAME,
} from "@/lib/leetcode/fixtures";

const state = vi.hoisted(() => ({
  sameOrigin: true,
  user: { id: "u1" } as { id: string } | null,
  db: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/origin", () => ({ isSameOrigin: () => state.sameOrigin }));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentUser: async () => state.user,
  createClient: async () => state.db,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => state.db }));

import { POST } from "./import/route";
import { DELETE, PUT } from "./route";

const url = "http://x/api/settings/leetcode";
const put = (body: unknown) =>
  PUT(
    new Request(url, {
      method: "PUT",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const remove = () => DELETE(new Request(url, { method: "DELETE" }));
const importAgain = () => POST(new Request(`${url}/import`, { method: "POST" }));

let logged: string[] = [];
let db = fakeDatabase();
function use(next: typeof db) {
  db = next;
  state.db = next.client;
}
function web() {
  const fake = fakeFetch(reply(profileReply), reply(recentReply));
  vi.stubGlobal("fetch", fake.fetcher);
  return fake;
}

beforeEach(() => {
  logged = [];
  vi.spyOn(console, "error").mockImplementation((line) => {
    logged.push(String(line));
  });
  state.sameOrigin = true;
  state.user = { id: "u1" };
  use(fakeDatabase());
  vi.stubEnv("DIAGNOSIS_ENABLED", "true");
  vi.stubEnv("LEETCODE_IMPORT_ENABLED", "true");
  vi.stubEnv("SITE_URL", "https://careeros.example");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const calls = [() => put({ username: USERNAME }), remove, importAgain];

describe("/api/settings/leetcode", () => {
  it("SEC-08 AUTH-03 another origin is 403 and no session is 401, before anything runs", async () => {
    const fake = web();
    state.sameOrigin = false;
    for (const call of calls) expect((await call()).status).toBe(403);
    state.sameOrigin = true;
    state.user = null;
    for (const call of calls) expect((await call()).status).toBe(401);
    expect(db.calls).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it("DGN-01 SEC-10 a wrong body is 400 and reaches neither the database nor LeetCode", async () => {
    const fake = web();
    for (const body of ["x", {}, { username: "a b" }, { username: "a", userId: "u2" }]) {
      const res = await put(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "INVALID_REQUEST" });
    }
    expect(db.calls).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it("DGN-04 saving imports right away, for the session's user only", async () => {
    web();
    const res = await put({ username: USERNAME });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ saved: true, import: { status: "imported" } });
    expect(db.calls.slice(0, 2)).toEqual([
      ["save_leetcode_username", { p_username: USERNAME }],
      ["begin_leetcode_import", { p_user_id: "u1" }],
    ]);
  });

  it("DGN-05 DGN-11 DGN-12 the username stays saved when the import is refused, off or fails", async () => {
    vi.stubGlobal("fetch", fakeFetch(reply("<html>", 429)).fetcher);
    const blocked = await put({ username: USERNAME });
    expect(blocked.status).toBe(200);
    expect(await blocked.json()).toEqual({ saved: true, import: { status: "unavailable" } });

    vi.stubEnv("LEETCODE_IMPORT_ENABLED", "");
    use(fakeDatabase());
    const off = await put({ username: USERNAME });
    expect(await off.json()).toEqual({ saved: true, import: { status: "turned_off" } });
    expect(db.names()).toEqual(["save_leetcode_username"]);
    expect(logged.join()).not.toContain(USERNAME);
  });

  it("DGN-05 Import again answers 200 with the outcome and the next allowed time", async () => {
    use(
      fakeDatabase({
        begin_leetcode_import: {
          data: [{ outcome: "cooldown", next_allowed_at: "2026-12-27T10:00:00+00:00" }],
          error: null,
        },
      }),
    );
    const res = await importAgain();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      import: { status: "cooldown", nextAllowedAt: "2026-12-27T10:00:00.000Z" },
    });
    expect(db.names()).toEqual(["begin_leetcode_import"]);
  });

  it("DGN-03 Remove calls remove_leetcode_username only, also with the import off", async () => {
    vi.stubEnv("LEETCODE_IMPORT_ENABLED", "");
    const res = await remove();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ removed: true });
    expect(db.names()).toEqual(["remove_leetcode_username"]);
  });

  it("DGN-43 database errors map to a status; the log holds code and status, never the message", async () => {
    const failing = (code: string) => {
      const error = { data: null, error: { code, message: `boom ${USERNAME}` }, status: 400 };
      use(fakeDatabase({ save_leetcode_username: error, remove_leetcode_username: error }));
    };
    for (const [code, status, name] of [
      ["PT401", 401, "NOT_AUTHENTICATED"],
      ["23503", 401, "NOT_AUTHENTICATED"],
      ["22023", 400, "INVALID_REQUEST"],
      ["XX000", 500, "INTERNAL"],
    ] as const) {
      failing(code);
      for (const call of [calls[0], remove] as (() => Promise<Response>)[]) {
        const res = await call();
        expect(res.status).toBe(status);
        expect(await res.json()).toEqual({ error: name });
      }
    }
    expect(logged.map((l) => JSON.parse(l))).toEqual([
      { level: "error", event: "leetcode.save_failed", code: "XX000", status: 400 },
      { level: "error", event: "leetcode.remove_failed", code: "XX000", status: 400 },
    ]);
  });
});

describe("DGN-56 release switch", () => {
  it("DGN-56 off: save and Import again answer 404 and read or write nothing; DELETE still removes", async () => {
    vi.stubEnv("DIAGNOSIS_ENABLED", "");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    for (const call of [() => put({ username: USERNAME }), importAgain]) {
      const response = await call();
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "NOT_FOUND" });
    }
    expect(fetcher).not.toHaveBeenCalled();
    const removed = await remove();
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ removed: true });
  });
});
