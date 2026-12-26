import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  CLAIM,
  fakeDatabase,
  fakeFetch,
  profileReply,
  recentReply,
  reply,
  USERNAME,
} from "./fixtures";
import { importLeetCodeProfile } from "./import";

const USER = "user-1";
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, "error").mockImplementation((line) => {
    logged.push(String(line));
  });
  vi.stubEnv("LEETCODE_IMPORT_ENABLED", "true");
  vi.stubEnv("SITE_URL", "https://careeros.example");
});
afterEach(() => vi.unstubAllEnvs());

const good = () => fakeFetch(reply(profileReply), reply(recentReply));

function run(db = fakeDatabase(), web = good()) {
  const outcome = importLeetCodeProfile(USER, {
    // The fakes stand in for both clients: the service role and the user's session.
    admin: () => db.client as never,
    session: db.client as never,
    fetcher: web.fetcher,
  });
  return { outcome, db, web };
}

/** DGN-43: no log line and no outcome carries the username, a number or database text. */
function expectClean(outcome: unknown) {
  const text = JSON.stringify([outcome, logged]);
  for (const secret of [
    USERNAME,
    "4321",
    "2111",
    "1777",
    "1234",
    "917",
    "611",
    "two-sum",
    "boom",
  ]) {
    expect(text).not.toContain(secret);
  }
}

const released = (blocked: boolean) => [
  "fail_leetcode_import",
  { p_user_id: USER, p_claim_id: CLAIM, p_blocked: blocked },
];
const dbError = (code: string) => ({
  data: null,
  error: { code, message: `boom ${USERNAME} 4321`, details: "boom" },
  status: 500,
});

describe("LeetCode import", () => {
  it("DGN-12 off: no begin, no database call and no request", async () => {
    for (const value of [undefined, "", "1", "TRUE"]) {
      vi.stubEnv("LEETCODE_IMPORT_ENABLED", value);
      const { outcome, db, web } = run();
      expect(await outcome).toEqual({ status: "turned_off" });
      expect(db.calls).toEqual([]);
      expect(web.calls).toEqual([]);
    }
  });

  it("DGN-10 a valid reply: begin, two calls, the catalog for the recent slugs, finish", async () => {
    const { outcome, db } = run();
    expect(await outcome).toEqual({ status: "imported" });
    expect(db.calls).toEqual([
      ["begin_leetcode_import", { p_user_id: USER }],
      ["get_catalog_topics", { p_slugs: ["two-sum", "valid-anagram", "not-in-catalog"] }],
      [
        "finish_leetcode_import",
        {
          p_user_id: USER,
          p_claim_id: CLAIM,
          p_solved_easy: 2111,
          p_solved_medium: 1777,
          p_solved_hard: 433,
          p_solved_all: 4321,
          p_topics: [
            { topic_slug: "dynamic-programming", solved: 917, last_accepted_at: null },
            { topic_slug: "hash-table", solved: 611, last_accepted_at: "2025-12-29T09:20:00.000Z" },
            { topic_slug: "array", solved: 1234, last_accepted_at: "2025-12-29T09:20:00.000Z" },
            { topic_slug: "string", solved: 0, last_accepted_at: null },
          ],
        },
      ],
    ]);
    expectClean({ status: "imported" });
  });

  it("DGN-07 the catalog is read with the user's session, the lifecycle with the service role", async () => {
    const admin = fakeDatabase();
    const session = fakeDatabase();
    const outcome = await importLeetCodeProfile(USER, {
      admin: () => admin.client as never,
      session: session.client as never,
      fetcher: good().fetcher,
    });
    expect(outcome).toEqual({ status: "imported" });
    expect(session.names()).toEqual(["get_catalog_topics"]);
    expect(admin.names()).toEqual(["begin_leetcode_import", "finish_leetcode_import"]);
  });

  it("DGN-07 DGN-43 no slug and no username is ever in a request URL", async () => {
    const urls: string[] = [];
    // Real Supabase clients, so the URLs are the ones PostgREST would get.
    const database = fakeDatabase();
    const client = createClient("http://127.0.0.1:1", "test-key-not-real", {
      global: {
        fetch: async (input, init) => {
          const url = String(input);
          urls.push(url);
          const name = new URL(url).pathname.split("/").at(-1) as string;
          const { data } = (await database.client.rpc(name, init?.body)) as { data: unknown };
          return reply(data);
        },
      },
    });
    const web = good();
    const outcome = await importLeetCodeProfile(USER, {
      admin: () => client as never,
      session: client as never,
      fetcher: web.fetcher,
    });
    expect(outcome).toEqual({ status: "imported" });
    expect(database.names()).toContain("get_catalog_topics");
    for (const url of [...urls, ...web.calls.map((c) => c.url)]) {
      for (const secret of [USERNAME, "two-sum", "valid-anagram", "not-in-catalog"]) {
        expect(url).not.toContain(secret);
      }
    }
  });

  it("DGN-10 with no recent submission the catalog is not read", async () => {
    const web = fakeFetch(reply(profileReply), reply({ data: { recentAcSubmissionList: [] } }));
    const { outcome, db } = run(fakeDatabase(), web);
    expect(await outcome).toEqual({ status: "imported" });
    expect(db.names()).toEqual(["begin_leetcode_import", "finish_leetcode_import"]);
  });

  it("DGN-05 DGN-06 DGN-08 a refused begin makes no request and frees nothing", async () => {
    const at = "2026-12-27T10:00:00.123456+00:00";
    const next = "2026-12-27T10:00:00.123Z";
    const cases = [
      ["no_username", { status: "no_username" }],
      ["paused", { status: "unavailable" }],
      ["busy", { status: "busy" }],
      ["cooldown", { status: "cooldown", nextAllowedAt: next }],
      ["attempts", { status: "attempts", nextAllowedAt: next }],
    ] as const;
    for (const [word, expected] of cases) {
      const db = fakeDatabase({
        begin_leetcode_import: {
          data: [{ outcome: word, claim_id: null, username: null, next_allowed_at: at }],
          error: null,
        },
      });
      const { outcome, web } = run(db);
      expect(await outcome).toEqual(expected);
      expect(db.names()).toEqual(["begin_leetcode_import"]);
      expect(web.calls).toEqual([]);
    }
    expect(logged).toEqual([]);
  });

  it("DGN-43 a failed begin is unavailable and logs the code and status only", async () => {
    for (const failure of [dbError("XX000"), new Error(`boom ${USERNAME}`)]) {
      logged = [];
      const { outcome, web } = run(fakeDatabase({ begin_leetcode_import: failure }));
      expect(await outcome).toEqual({ status: "unavailable" });
      expect(web.calls).toEqual([]);
      expect(logged).toHaveLength(1);
      expectClean(null);
    }
  });

  it("DGN-08 a block pauses (p_blocked) and is logged once with the status only", async () => {
    const { outcome, db } = run(fakeDatabase(), fakeFetch(reply("<html></html>", 403)));
    expect(await outcome).toEqual({ status: "unavailable" });
    expect(db.calls.at(-1)).toEqual(released(true));
    expect(logged.map((l) => JSON.parse(l))).toEqual([
      { level: "error", event: "leetcode.blocked", status: 403 },
    ]);
  });

  it("DGN-09 DGN-11 a failure or an unknown user frees the slot without a pause", async () => {
    const failed = run(fakeDatabase(), fakeFetch(reply({ errors: [{ message: USERNAME }] })));
    expect(await failed.outcome).toEqual({ status: "unavailable" });
    expect(failed.db.calls.at(-1)).toEqual(released(false));
    expect(JSON.parse(logged[0] ?? "{}")).toEqual({
      level: "error",
      event: "leetcode.import_failed",
      code: "graphql_errors",
      status: 200,
    });
    expectClean(null);

    logged = [];
    const unknown = run(fakeDatabase(), fakeFetch(reply({ data: { matchedUser: null } })));
    expect(await unknown.outcome).toEqual({ status: "not_found" });
    expect(unknown.db.names()).toEqual(["begin_leetcode_import", "fail_leetcode_import"]);
    expect(unknown.db.calls.at(-1)).toEqual(released(false));
    expect(logged).toEqual([]);
  });

  it("DGN-06 any error after begin frees the slot: thrown, catalog, finish error or false", async () => {
    const boom = new Error(`boom ${USERNAME}`);
    const dbs = [
      fakeDatabase({}, dbError("XX000")),
      fakeDatabase({}, boom),
      fakeDatabase({ finish_leetcode_import: dbError("22023") }),
      fakeDatabase({ finish_leetcode_import: boom }),
      fakeDatabase({ finish_leetcode_import: { data: false, error: null } }),
    ];
    for (const db of dbs) {
      logged = [];
      const { outcome } = run(db);
      expect(await outcome).toEqual({ status: "unavailable" });
      expect(db.calls.at(-1)).toEqual(released(false));
      expect(logged).toHaveLength(1);
      expectClean(null);
    }
    // A missing SITE_URL throws after begin.
    vi.stubEnv("SITE_URL", "");
    const { outcome, db } = run();
    expect(await outcome).toEqual({ status: "unavailable" });
    expect(db.calls.at(-1)).toEqual(released(false));
  });

  it("DGN-08 a release that errors is tried once more, so the pause is not lost", async () => {
    for (const first of [dbError("XX000"), new Error("boom")]) {
      logged = [];
      const db = fakeDatabase();
      const rpc = db.client.rpc;
      let failures = 0;
      db.client.rpc = async (name: string, args?: unknown) => {
        const result = rpc(name, args);
        if (name !== "fail_leetcode_import" || failures++ > 0) return result;
        if (first instanceof Error) throw first;
        return first;
      };
      const web = fakeFetch(reply("<html>", 429));
      const { outcome } = run(db, web);
      expect(await outcome).toEqual({ status: "unavailable" });
      expect(db.calls.slice(1)).toEqual([released(true), released(true)]);
      expect(web.calls).toHaveLength(1);
      expect(logged.join()).not.toContain("release_failed");
    }
  });

  it("DGN-06 DGN-11 a release that keeps failing does not hide the first result", async () => {
    for (const release of [dbError("XX000"), new Error(`boom ${USERNAME}`)]) {
      logged = [];
      const db = fakeDatabase({ fail_leetcode_import: release });
      const { outcome } = run(db, fakeFetch(reply({ data: { matchedUser: null } })));
      expect(await outcome).toEqual({ status: "not_found" });
      expect(db.names().filter((n) => n === "fail_leetcode_import")).toHaveLength(2);
      expect(logged).toHaveLength(1);
      expectClean(null);
    }
  });
});
