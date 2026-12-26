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
      [
        "problem_catalog",
        {
          columns: "slug, topic_slugs",
          column: "slug",
          values: ["two-sum", "valid-anagram", "not-in-catalog"],
        },
      ],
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

  it("DGN-06 DGN-11 a failing release does not hide the first result", async () => {
    for (const release of [dbError("XX000"), new Error(`boom ${USERNAME}`)]) {
      logged = [];
      const db = fakeDatabase({ fail_leetcode_import: release });
      const { outcome } = run(db, fakeFetch(reply({ data: { matchedUser: null } })));
      expect(await outcome).toEqual({ status: "not_found" });
      expect(logged).toHaveLength(1);
      expectClean(null);
    }
  });
});
