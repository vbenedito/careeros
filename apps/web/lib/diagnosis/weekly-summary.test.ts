/**
 * The whole flow of the weekly paragraph with a fake provider and a fake database: the real
 * `generate` (lib/llm), the real reads and the real rules run in between.
 */
import { WEEKLY_SUMMARY, WeeklySummaryReplySchema } from "@careeros/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { generate } from "@/lib/llm";
import { answer, fakeProvider, MemoryStore } from "@/lib/llm/fixtures";
import type { LlmProviderResult, LlmRequest } from "@/lib/llm/types";
import { CLAIM, DAY, EMAIL, FakeDatabase, HOUR, SLUG, USER, USERNAME } from "./fixtures";
import { AFTER_CALL_MS, LATEST_CALL_START_MS, ROUTE_MAX_MS, weeklySummary } from "./weekly-summary";

const PARAGRAPH = "Focus on Graph this week.";
let logged: string[] = [];
let db: FakeDatabase;
let calls: LlmRequest[] = [];
let provide: () => LlmProviderResult | Promise<LlmProviderResult>;
let store: MemoryStore;

beforeEach(() => {
  logged = [];
  for (const method of ["error", "warn", "log", "info"] as const) {
    vi.spyOn(console, method).mockImplementation((line) => {
      logged.push(String(line));
    });
  }
  vi.stubEnv("AI_ENABLED", "true");
  vi.stubEnv("AI_MONTHLY_SPEND_CAP_USD", "5");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  db = new FakeDatabase();
  store = new MemoryStore();
  calls = [];
  provide = () => answer(JSON.stringify({ paragraph: PARAGRAPH }));
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const createProvider = fakeProvider(async (request) => {
  calls.push(request);
  return provide();
});
async function view(timeZone = "UTC") {
  const reply = await weeklySummary(USER, {
    session: db.client,
    admin: () => db.client,
    timeZone,
    startedAt: performance.now(),
    write: (input, beforeCall) =>
      generate("weekly_summary", input, { userId: USER, store, createProvider, beforeCall }),
  });
  // Every reply is one of the typed outcomes.
  expect(WeeklySummaryReplySchema.parse(reply)).toEqual(reply);
  return reply;
}
const ready = { status: "ready", paragraph: PARAGRAPH, createdAt: expect.any(String) };
const unavailable = { status: "unavailable" };
const claimCalls = () => db.names().filter((n) => n.endsWith("_weekly_summary"));

describe("weekly summary: when it is written (DGN-30)", () => {
  it("DGN-31 AC9 without the notice no provider call is made; accepted, one call", async () => {
    db.notice = false;
    expect(await view()).toEqual({ status: "notice", provider: "anthropic" });
    expect(calls).toHaveLength(0);
    db.notice = true;
    expect(await view()).toEqual(ready);
    expect(calls).toHaveLength(1);
  });

  it("DGN-57 a notice accepted for another provider: nothing is sent until it is accepted again", async () => {
    vi.stubEnv("AI_MODEL", "gpt-6-luna");
    vi.stubEnv("OPENAI_API_KEY", "test-key-2");
    expect(await view()).toEqual({ status: "notice", provider: "openai" });
    expect(calls).toHaveLength(0);
    db.noticeProvider = "openai";
    expect(await view()).toEqual(ready);
    expect(calls.map((c) => c.model)).toEqual(["gpt-6-luna"]);
  });

  it("DGN-57 DGN-29 a stored paragraph is still shown after a change of provider", async () => {
    db.store("Old.");
    vi.stubEnv("AI_MODEL", "gpt-6-luna");
    expect(await view()).toMatchObject({ status: "ready", paragraph: "Old." });
    expect(claimCalls()).toEqual([]);
  });

  it("DGN-57 DGN-40 a model that is not in the list: unavailable, with no claim", async () => {
    vi.stubEnv("AI_MODEL", "some-model");
    expect(await view()).toEqual(unavailable);
    expect(claimCalls()).toEqual([]);
  });

  it("DGN-29 AC9 a second view within 7 days returns the stored paragraph with no call", async () => {
    const first = await view();
    db.requests = [];
    expect(await view()).toEqual(first);
    expect(calls).toHaveLength(1);
    expect(claimCalls()).toEqual([]);
  });

  it("DGN-30 AC9 two parallel views make one call", async () => {
    const replies = await Promise.all([view(), view()]);
    expect(calls).toHaveLength(1);
    expect(replies.map((r) => r.status).sort()).toEqual(["busy", "ready"]);
  });

  it("DGN-29 a paragraph of 7 days is written again", async () => {
    db.store("Old.", 7 * DAY - HOUR);
    expect(await view()).toMatchObject({ paragraph: "Old." });
    db.store("Old.", 7 * DAY);
    expect(await view()).toEqual(ready);
    expect(calls).toHaveLength(1);
  });

  it("DGN-36 a stored paragraph is not shown when the notice is not accepted", async () => {
    db.store("Old.");
    db.notice = false;
    expect(await view()).toEqual({ status: "notice", provider: "anthropic" });
  });

  it("DGN-30 AC16 with the paragraph deleted inside the 7 days, the reply gives the next date", async () => {
    await view();
    db.summary = null; // The switch, Remove or a username change.
    const reply = await view();
    expect(reply).toEqual({ status: "not_due", nextAt: expect.any(String) });
    expect(calls).toHaveLength(1);
  });

  it("DGN-30 a paragraph stored by another tab just before begin is returned", async () => {
    db.claim = "finished";
    db.before = ({ name }) => {
      if (name === "begin_weekly_summary") db.store("Other tab.");
    };
    expect(await view()).toMatchObject({ status: "ready", paragraph: "Other tab." });
    expect(calls).toHaveLength(0);
  });

  it("DGN-30 with no status and no date there is no call, and the claim is released", async () => {
    db.tables.leetcode_profiles = [];
    db.tables.leetcode_topic_counts = [];
    expect(await view()).toEqual({ status: "no_data" });
    db.tables.problem_catalog = [];
    expect(await view()).toEqual({ status: "no_data" });
    expect(calls).toHaveLength(0);
    expect(claimCalls()).toEqual([
      "begin_weekly_summary",
      "release_weekly_summary",
      "begin_weekly_summary",
      "release_weekly_summary",
    ]);
  });

  it("DGN-30 a tracked date alone is enough", async () => {
    db.tables.leetcode_profiles = [];
    db.tables.get_problem_last_days = [
      { domain: "leetcode.com", problem_slug: SLUG, last_day: "2026-01-01" },
    ];
    expect(await view()).toEqual(ready);
  });
});

describe("weekly summary: what is sent and stored", () => {
  it("DGN-32 AC10 the request built from the rows holds no email, user id, username, slug or title", async () => {
    db.tables.get_problem_last_days = [
      { domain: "leetcode.com", problem_slug: SLUG, last_day: "2026-01-01" },
    ];
    await view();
    const request = JSON.stringify(calls[0]);
    expect(request).toContain("Graph");
    for (const secret of [EMAIL, USER, USERNAME, SLUG, "zz-", "leetcode.com", "slug", "title"]) {
      expect(calls[0]?.user, secret).not.toContain(secret);
    }
    const data = /<data>\n(.*)\n<\/data>/.exec(calls[0]?.user ?? "")?.[1];
    const sent = JSON.parse(data ?? "");
    expect(sent).toEqual({
      topics: expect.arrayContaining([
        // The last tracked day of `graph` is unknown: the tracked problem is an `array` one.
        { name: "Graph", solved: 1, status: "gap", daysSince: "unknown", stale: false },
        { name: "Array", solved: 18, status: "strength", daysSince: 2, stale: false },
      ]),
      solvedByDifficulty: { easy: 4, medium: 3, hard: 2, all: 9 },
    });
    expect(sent.topics).toHaveLength(21);
  });

  it("DGN-33 DATA-22 finish gets the claim, the paragraph and the model of the call", async () => {
    await view();
    expect(db.requests.find((r) => r.name === "finish_weekly_summary")?.body).toEqual({
      p_user_id: USER,
      p_claim_id: CLAIM,
      p_paragraph: PARAGRAPH,
      p_model: calls[0]?.model,
    });
  });

  it("DGN-33 DGN-35 AC11 too long or a wrong shape: nothing is stored or returned", async () => {
    for (const text of [
      JSON.stringify({ paragraph: "x".repeat(WEEKLY_SUMMARY.WEEKLY_SUMMARY_MAX_CHARS + 1) }),
      JSON.stringify({ paragraph: PARAGRAPH, link: "https://example.test" }),
      PARAGRAPH,
      null,
    ]) {
      db.claim = "none";
      provide = () => answer(text);
      expect(await view()).toEqual(unavailable);
      expect(db.claim).toBe("failed");
    }
    expect(db.count("finish_weekly_summary")).toBe(0);
  });

  it("DGN-34 AC11 a paragraph with a tag stays the same text", async () => {
    provide = () => answer(JSON.stringify({ paragraph: "Do <b>graphs</b>." }));
    expect(await view()).toMatchObject({ status: "ready", paragraph: "Do <b>graphs</b>." });
  });

  it("DGN-03 DGN-36 the username, import or notice changes during the call: nothing is returned", async () => {
    provide = () => {
      db.importAgain();
      return answer(JSON.stringify({ paragraph: PARAGRAPH }));
    };
    expect(await view()).toEqual(unavailable);
    expect(db.summary).toBeNull();
    // finish ended the claim itself.
    expect(claimCalls()).toEqual([
      "begin_weekly_summary",
      "check_weekly_summary",
      "finish_weekly_summary",
    ]);
  });
});

describe("weekly summary: the last check before the call (DGN-31, DGN-36)", () => {
  /** Runs `change` while the catalog is read, once. */
  const duringRead = (change: () => void) => {
    let done = false;
    db.before = ({ name }) => {
      if (name !== "problem_catalog" || done) return;
      done = true;
      change();
    };
  };

  it.each([
    ["the switch is turned off", "switchOff", "notice"],
    ["the username is removed", "removeUsername", "no_data"],
    ["the username is changed", "changeUsername", "no_data"],
    ["a new import is stored", "importAgain", "ready"],
  ] as const)(
    "DGN-31 DGN-36 AC16 %s during the reads: nothing is sent, and nothing waits",
    async (_, change, next) => {
      // Tracked days keep the try alive after the import data is gone.
      const tracked = [{ domain: "leetcode.com", problem_slug: SLUG, last_day: "2026-01-01" }];
      db.tables.get_problem_last_days = tracked;
      duringRead(db[change]);
      expect(await view()).toEqual(unavailable);
      expect(calls).toHaveLength(0);
      expect(store.calls).toEqual([]);
      expect(claimCalls()).toEqual([
        "begin_weekly_summary",
        "check_weekly_summary",
        "release_weekly_summary",
      ]);
      // Neither a failed try nor the 7 days: the next view starts fresh.
      expect(db.claim).toBe("none");
      db.tables.get_problem_last_days = [];
      expect((await view()).status).toBe(next);
    },
  );

  it("DGN-31 the check comes after the month's spend is read, right before the call", async () => {
    const steps: string[] = [];
    vi.spyOn(store, "tokensSince").mockImplementation(async () => {
      steps.push("spend");
      return [];
    });
    db.before = ({ name }) => {
      if (name === "check_weekly_summary") steps.push("check");
    };
    provide = () => {
      steps.push("call");
      return answer(JSON.stringify({ paragraph: PARAGRAPH }));
    };
    await view();
    expect(steps).toEqual(["spend", "check", "call"]);
  });

  it.each([
    ["an error", { code: "57014", status: 500 }],
    ["a broken connection", "network"],
    ["no answer (null)", null],
  ] as const)(
    "DGN-31 DGN-35 a check with %s: no call, and it is a failed try",
    async (_, failure) => {
      if (failure) db.failures.check_weekly_summary = [failure];
      else db.nullCheck = true;
      expect(await view()).toEqual(unavailable);
      expect(calls).toHaveLength(0);
      expect(store.calls).toEqual([]);
      expect(db.claim).toBe("failed");
    },
  );

  it("DGN-30 DGN-35 after slow reads the call is not started: no call, a failed try", async () => {
    let late = 0;
    const real = performance.now.bind(performance);
    const clock = vi.spyOn(performance, "now").mockImplementation(() => real() + late);
    duringRead(() => {
      late = LATEST_CALL_START_MS + 1;
    });
    expect(await view()).toEqual(unavailable);
    expect(calls).toHaveLength(0);
    expect(store.calls).toEqual([]);
    expect(db.claim).toBe("failed");
    expect(logged.map((l) => JSON.parse(l).event)).toEqual(["summary.too_late"]);

    // A slow read that leaves enough time still ends in a paragraph.
    db.claim = "none";
    late = 0;
    duringRead(() => {
      late = LATEST_CALL_START_MS - 5_000;
    });
    expect(await view()).toEqual(ready);
    clock.mockRestore();
  });

  it("DGN-30 the latest start leaves room for the whole call and what follows it", () => {
    expect(
      LATEST_CALL_START_MS + WEEKLY_SUMMARY.WEEKLY_SUMMARY_TIMEOUT_MS + AFTER_CALL_MS,
    ).toBeLessThanOrEqual(ROUTE_MAX_MS);
    expect(LATEST_CALL_START_MS).toBe(30_000);
  });
});

describe("weekly summary: failures (DGN-35)", () => {
  it("DGN-40 AC12 with AI off nothing is called or written, and a stored paragraph still shows", async () => {
    vi.stubEnv("AI_ENABLED", "");
    expect(await view()).toEqual(unavailable);
    expect(claimCalls()).toEqual([]);
    db.store("Stored.");
    expect(await view()).toMatchObject({ status: "ready", paragraph: "Stored." });
    expect(calls).toHaveLength(0);
  });

  it("DGN-41 AC12 at the cap no call is made, one row is written and the next view waits", async () => {
    vi.stubEnv("AI_MONTHLY_SPEND_CAP_USD", "0");
    expect(await view()).toEqual(unavailable);
    expect(await view()).toEqual(unavailable);
    expect(calls).toHaveLength(0);
    expect(store.calls.map((c) => c.status)).toEqual(["refused_by_cap"]);
  });

  it("DGN-35 a provider error ends the claim, and the next view does not call again", async () => {
    provide = () => ({ ok: false, code: "http_error", httpStatus: 529 });
    expect(await view()).toEqual(unavailable);
    expect(db.claim).toBe("failed");
    expect(await view()).toEqual(unavailable);
    expect(calls).toHaveLength(1);
  });

  it("DGN-35 a failed read of the numbers ends the claim with no call", async () => {
    db.failures.problem_catalog = [{ code: "57014", status: 500 }];
    expect(await view()).toEqual(unavailable);
    expect(db.claim).toBe("failed");
    expect(calls).toHaveLength(0);
  });

  it("DASH-07 a zone the database does not know falls back to UTC", async () => {
    db.failures.get_problem_last_days = [{ code: "22023", message: "INVALID_TIME_ZONE" }];
    expect(await view("America/Sao_Paulo")).toEqual(ready);
    const zones = db.requests.filter((r) => r.name === "get_problem_last_days");
    expect(zones.map((r) => r.body.p_tz)).toEqual(["America/Sao_Paulo", "UTC"]);
  });

  it.each([
    ["a database error", { code: "57014", status: 500 }],
    ["a broken connection", "network"],
  ] as const)("DGN-30 finish is tried again after %s: the call is paid", async (_, failure) => {
    db.failures.finish_weekly_summary = [failure];
    expect(await view()).toEqual(ready);
    expect(db.count("finish_weekly_summary")).toBe(2);
    expect(calls).toHaveLength(1);
  });

  it("DGN-30 a finish whose reply was lost is repeated and the paragraph is returned", async () => {
    let lost = false;
    db.before = (request) => {
      if (request.name !== "finish_weekly_summary" || lost) return;
      lost = true;
      // The database did it; the reply never arrived.
      db.claim = "finished";
      db.store(PARAGRAPH);
      throw new TypeError("fetch failed");
    };
    expect(await view()).toEqual(ready);
    expect(calls).toHaveLength(1);
  });

  it("DGN-30 finish and fail each stop after two tries, and nothing is thrown", async () => {
    const down = { code: "57014", status: 500 };
    db.failures.finish_weekly_summary = [down, down];
    db.failures.fail_weekly_summary = [down, down];
    expect(await view()).toEqual(unavailable);
    expect(claimCalls()).toEqual([
      "begin_weekly_summary",
      "check_weekly_summary",
      "finish_weekly_summary",
      "finish_weekly_summary",
      "fail_weekly_summary",
      "fail_weekly_summary",
    ]);
  });

  it("DGN-35 a failed first read or begin answers unavailable, with no call", async () => {
    for (const name of ["ai_notices", "diagnosis_summaries", "begin_weekly_summary"]) {
      for (const failure of [{ code: "42501", status: 403 }, { code: "XX000" }] as const) {
        db.failures[name] = [failure];
        expect(await view(), name).toEqual(unavailable);
      }
    }
    expect(calls).toHaveLength(0);
    expect(db.claim).toBe("none");
  });

  it("DGN-43 AC13 no log holds the input, the output, the username or a database message", async () => {
    await view();
    const error = { code: "XX000", status: 500 };
    for (const name of [
      "ai_notices",
      "begin_weekly_summary",
      "problem_catalog",
      "check_weekly_summary",
      "finish_weekly_summary",
      "fail_weekly_summary",
    ]) {
      db.summary = null;
      db.claim = "none";
      db.failures = { [name]: [error, error] };
      if (name === "fail_weekly_summary") provide = () => answer(`${PARAGRAPH} not JSON`);
      await view();
    }
    db.failures = {};
    db.claim = "none";
    provide = () => {
      db.importAgain();
      return answer(JSON.stringify({ paragraph: PARAGRAPH }));
    };
    await view();
    const text = logged.join("\n");
    expect(text).toContain("summary.finish_refused");
    expect(text).toContain("summary.fail_weekly_summary");
    for (const secret of [PARAGRAPH, "Focus", "Graph", USERNAME, USER, SLUG, CLAIM, "boom"]) {
      expect(text, secret).not.toContain(secret);
    }
  });
});
