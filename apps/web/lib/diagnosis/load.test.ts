import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DAY, FakeDatabase, manyProblems, SLUG, USER, USERNAME } from "./fixtures";
import { loadDiagnosis, MAX_PAGES, PAGE_ROWS } from "./load";

let logged: string[] = [];
let db: FakeDatabase;
beforeEach(() => {
  logged = [];
  vi.spyOn(console, "error").mockImplementation((line) => {
    logged.push(String(line));
  });
  db = new FakeDatabase();
});
const load = () => loadDiagnosis(db.client, "America/Sao_Paulo");
const topicsOf = async () => {
  const result = await load();
  if (!result.ok) throw new Error(result.reason);
  return new Map(result.diagnosis.topics.map((t) => [t.slug, t]));
};

describe("loadDiagnosis", () => {
  it("DGN-21 DGN-25 builds the diagnosis from the rows of the database", async () => {
    const result = await load();
    expect(result).toMatchObject({
      ok: true,
      diagnosis: {
        solvedByDifficulty: { easy: 4, medium: 3, hard: 2, all: 9 },
      },
    });
  });

  it("DGN-46 says whether a username is saved and gives the goal, without the username", async () => {
    const saved = await load();
    expect(saved).toMatchObject({ ok: true, hasUsername: true, goal: 30 });
    expect(JSON.stringify(saved)).not.toContain(USERNAME);
    db.tables.leetcode_profiles = [];
    db.tables.account_settings = [{ diagnosis_goal: 40 }];
    expect(await load()).toMatchObject({ hasUsername: false, goal: 40 });
  });

  it("DGN-22 DGN-49 has the 21 topics; with no row the goal is 30", async () => {
    const topics = await topicsOf();
    expect(topics.size).toBe(21);
    expect(topics.get("array")).toMatchObject({
      target: 30,
      solved: 18,
      status: "strength",
      daysSince: 2,
    });
    expect(topics.get("graph")).toMatchObject({ target: 15, solved: 1, status: "gap" });
  });

  it("DGN-49 DATA-13 takes the goal of the user's row", async () => {
    db.tables.account_settings = [{ diagnosis_goal: 100 }];
    expect((await topicsOf()).get("array")).toMatchObject({ target: 100, status: "gap" });
  });

  it("DGN-22 DGN-50 works with an empty catalog", async () => {
    db.tables.problem_catalog = [];
    db.tables.get_problem_last_days = [
      { domain: "leetcode.com", problem_slug: SLUG, last_day: "2026-01-01" },
    ];
    const topics = await topicsOf();
    expect(topics.size).toBe(21);
    expect(topics.get("array")).toMatchObject({ status: "strength", practised: "unknown" });
  });

  it("DGN-50 counts a problem tracked on both sites once", async () => {
    db.tables.get_problem_last_days = ["leetcode.com", "neetcode.io"].map((domain) => ({
      domain,
      problem_slug: SLUG,
      last_day: "2026-01-01",
    }));
    expect((await topicsOf()).get("array")?.practised).toBe(1);
  });

  it("DGN-13 a username without an import gives no counts, only tracked days", async () => {
    db.tables.leetcode_profiles = [{ imported_at: null }];
    db.tables.leetcode_topic_counts = [];
    const today = new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10);
    db.tables.get_problem_last_days = [
      { domain: "leetcode.com", problem_slug: SLUG, last_day: today },
    ];
    const array = (await topicsOf()).get("array");
    expect(array).toMatchObject({ solved: "unknown", status: "not_enough_data" });
    expect([2, 3]).toContain(array?.daysSince);
    db.tables.leetcode_profiles = [];
    expect((await topicsOf()).get("array")?.solved).toBe("unknown");
  });

  it("DATA-19 DATA-25 lists longer than 1,000 rows are read to the end, in a fixed order", async () => {
    // Only the last row of each list says something about `graph`.
    db.tables.problem_catalog = manyProblems(2 * PAGE_ROWS + 1, "graph");
    db.tables.get_problem_last_days = Array.from({ length: PAGE_ROWS + 1 }, (_, i) => ({
      domain: "leetcode.com",
      problem_slug: `zz-p0${i === PAGE_ROWS ? 2000 : 1000 + (i % 1000)}`,
      last_day: "2020-01-01",
    }));
    const graph = (await topicsOf()).get("graph");
    expect(graph?.daysSince).toBeGreaterThan(2000);
    expect(db.count("problem_catalog")).toBe(3);
    expect(db.count("get_problem_last_days")).toBe(2);
    const orders = db.requests.map((r) => [r.name, new URL(r.url).searchParams.get("order")]);
    expect(Object.fromEntries(orders)).toMatchObject({
      problem_catalog: "slug.asc",
      leetcode_topic_counts: "topic_slug.asc",
      get_problem_last_days: "domain.asc,problem_slug.asc",
    });
  });

  it("DATA-19 a list of exactly one full page asks once more and stops", async () => {
    db.tables.problem_catalog = manyProblems(PAGE_ROWS, "graph");
    expect((await load()).ok).toBe(true);
    expect(db.count("problem_catalog")).toBe(2);
  });

  it.each(["problem_catalog", "get_problem_last_days"])(
    "DGN-23 a failed second page of %s fails the whole read",
    async (name) => {
      db.tables.problem_catalog = manyProblems(PAGE_ROWS + 1, "graph");
      db.tables.get_problem_last_days = Array.from({ length: PAGE_ROWS + 1 }, () => ({
        domain: "leetcode.com",
        problem_slug: SLUG,
        last_day: "2026-01-01",
      }));
      db.failures[name] = [null, { code: "57014", status: 500 }];
      expect(await load()).toEqual({ ok: false, reason: "temporary" });
      expect(logged.map((l) => JSON.parse(l))).toEqual([
        { level: "error", event: "diagnosis.load_failed", code: "57014", status: 500 },
      ]);
    },
  );

  it("DGN-43 every other failed read fails too, and the log holds a code and a status", async () => {
    for (const name of ["account_settings", "leetcode_profiles", "leetcode_topic_counts"]) {
      db.failures[name] = [{ code: "42501", status: 403 }];
      expect(await load(), name).toEqual({ ok: false, reason: "permanent" });
    }
    expect(logged).toHaveLength(3);
    expect(logged.join()).not.toMatch(new RegExp(`${USERNAME}|boom`));
  });

  it("DATA-25 the paging has an end: too many rows are an error, not a partial list", async () => {
    const row = { domain: "leetcode.com", problem_slug: SLUG, last_day: "2026-01-01" };
    db.tables.get_problem_last_days = Array(MAX_PAGES * PAGE_ROWS).fill(row);
    expect((await load()).ok).toBe(false);
    expect(db.count("get_problem_last_days")).toBe(MAX_PAGES);
    expect(logged.join()).toContain("too_many_rows");
  });

  it("DASH-07 a time zone the database does not know has its own reason", async () => {
    db.failures.get_problem_last_days = [{ code: "22023", message: "INVALID_TIME_ZONE" }];
    expect(await load()).toEqual({ ok: false, reason: "invalid-time-zone" });
    expect(logged).toEqual([]);
  });

  it("DGN-43 no URL holds a slug, a username or a user id, and the username is not read", async () => {
    db.tables.get_problem_last_days = [
      { domain: "leetcode.com", problem_slug: SLUG, last_day: "2026-01-01" },
    ];
    await load();
    const urls = db.requests.map((r) => r.url).join("\n");
    for (const secret of [SLUG, USERNAME, USER, "username"]) expect(urls).not.toContain(secret);
  });

  it("DATA-25 the page size equals the row limit of the API", () => {
    const config = resolve(import.meta.dirname, "../../../../supabase/config.toml");
    expect(/^max_rows = (\d+)$/m.exec(readFileSync(config, "utf8"))?.[1]).toBe(`${PAGE_ROWS}`);
  });
});
