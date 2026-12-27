/**
 * Diagnosis rules (specs/v2/01-diagnosis.md §4.3, acceptance criterion 8). All data is made up.
 */
import { describe, expect, it } from "vitest";
import {
  type Diagnosis,
  type DiagnosisImport,
  type DiagnosisInput,
  diagnose,
  topicShare,
  topicTarget,
  weeklySummaryInput,
} from "./diagnosis";
import { DiagnosisGoalRequestSchema } from "./schemas";
import { DIAGNOSIS_TOPICS } from "./topics";
import { WeeklySummaryInputSchema } from "./weekly-summary";

const problem = (slug: string, topicSlugs: string[]) => ({ slug, topicSlugs });

function imported(topics: Record<string, number | [number, string | null]> = {}): DiagnosisImport {
  return {
    solved: { easy: 3, medium: 2, hard: 1, all: 6 },
    importedAt: "2026-12-20T10:00:00Z",
    topics: Object.entries(topics).map(([slug, value]) => {
      const [solved, lastAcceptedAt] = Array.isArray(value) ? value : [value, null];
      return { slug, solved, lastAcceptedAt };
    }),
  };
}

function input(overrides: Partial<DiagnosisInput> = {}): DiagnosisInput {
  return {
    catalog: { problems: [problem("array-0", ["array"])] },
    goal: 10,
    import: imported(),
    tracked: [],
    now: new Date("2026-12-26T12:00:00Z"),
    timeZone: "UTC",
    ...overrides,
  };
}

const track = (problemSlug: string, domain = "leetcode.com", lastDay = "2026-12-24") => ({
  domain,
  problemSlug,
  lastDay,
});

function topicOf(result: Diagnosis, slug: string) {
  const topic = result.topics.find((t) => t.slug === slug);
  if (!topic) throw new Error(`no topic ${slug}`);
  return topic;
}
const arrayOf = (result: Diagnosis) => topicOf(result, "array");

describe("topics and targets", () => {
  it("DGN-22 the 21 topics of CareerOS, in three groups, with or without a catalog", () => {
    const result = diagnose(input({ catalog: { problems: [] } }));
    expect(result.topics).toHaveLength(21);
    const sizes = ["core", "important", "smaller"].map(
      (group) => DIAGNOSIS_TOPICS.filter((t) => t.group === group).length,
    );
    expect(sizes).toEqual([4, 12, 5]);
    expect(new Set(result.topics.map((t) => t.slug)).size).toBe(21);
    expect(topicOf(result, "heap-priority-queue")).toMatchObject({
      name: "Heap",
      group: "important",
    });
  });

  it("DGN-22 pins the slug and group of every topic", () => {
    expect(DIAGNOSIS_TOPICS.map((t) => `${t.slug}:${t.group}`)).toStrictEqual([
      "array:core",
      "string:core",
      "hash-table:core",
      "dynamic-programming:core",
      "two-pointers:important",
      "sliding-window:important",
      "binary-search:important",
      "linked-list:important",
      "stack:important",
      "tree:important",
      "depth-first-search:important",
      "breadth-first-search:important",
      "graph:important",
      "heap-priority-queue:important",
      "backtracking:important",
      "greedy:important",
      "trie:smaller",
      "union-find:smaller",
      "topological-sort:smaller",
      "prefix-sum:smaller",
      "bit-manipulation:smaller",
    ]);
  });

  it.each([
    [10, 10, 5, 3],
    [20, 20, 10, 5],
    [25, 25, 13, 6],
    [30, 30, 15, 8],
    [50, 50, 25, 13],
    [100, 100, 50, 25],
  ])("DGN-49 goal %i gives targets %i, %i and %i", (goal, core, important, smaller) => {
    expect(topicTarget(goal, "core")).toBe(core);
    expect(topicTarget(goal, "important")).toBe(important);
    expect(topicTarget(goal, "smaller")).toBe(smaller);
    const result = diagnose(input({ goal }));
    expect(["array", "stack", "trie"].map((slug) => topicOf(result, slug).target)).toStrictEqual([
      core,
      important,
      smaller,
    ]);
  });

  it.each([10, 30, 100])("DGN-49 the goal request takes %i", (goal) => {
    expect(DiagnosisGoalRequestSchema.safeParse({ goal }).success).toBe(true);
  });

  it.each([
    { goal: 9 },
    { goal: 101 },
    { goal: 30.5 },
    { goal: "30" },
    { goal: null },
    {},
    { goal: 30, other: 1 },
  ])("DGN-49 the goal request refuses %j", (body) => {
    expect(DiagnosisGoalRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("status", () => {
  it("DGN-22 the share is solved / target, capped at 1", () => {
    expect(topicShare(6, 10)).toBe(0.6);
    expect(topicShare(25, 10)).toBe(1);
  });

  // Goal 30: an important topic has target 15, a smaller one target 8.
  it.each([
    ["array", 30, 10, "gap"],
    ["array", 30, 11, "steady"],
    ["array", 30, 18, "strength"],
    ["array", 100, 34, "gap"],
    ["array", 100, 35, "steady"],
    ["array", 100, 59, "steady"],
    ["array", 100, 60, "strength"],
    ["stack", 30, 5, "gap"],
    ["stack", 30, 6, "steady"],
    ["stack", 30, 8, "steady"],
    ["stack", 30, 9, "strength"],
    ["trie", 30, 2, "gap"],
    ["trie", 30, 3, "steady"],
    ["trie", 30, 4, "steady"],
    ["trie", 30, 5, "strength"],
  ] as const)("DGN-22 %s with goal %i and %i solved is %s", (slug, goal, solved, status) => {
    const result = diagnose(input({ goal, import: imported({ [slug]: solved }) }));
    expect(topicOf(result, slug)).toMatchObject({ solved, status });
  });

  it("DGN-22 a topic missing from the import has 0 solved and is a gap; other tags are not listed", () => {
    const result = diagnose(input({ import: imported({ math: 5 }) }));
    expect(arrayOf(result)).toMatchObject({ solved: 0, status: "gap" });
    expect(result.topics.map((t) => t.slug)).not.toContain("math");
  });

  it("DGN-13 DGN-22 with no import, solved is unknown and the status not_enough_data", () => {
    const result = diagnose(input({ import: null, tracked: [track("array-0")] }));
    expect(arrayOf(result)).toMatchObject({ solved: "unknown", status: "not_enough_data" });
  });
});

describe("practised", () => {
  const catalog = {
    problems: [
      problem("two-sum", ["array", "hash-table", "array"]),
      problem("other", ["array"]),
      problem("odd", ["math"]),
    ],
  };
  const practised = (
    tracked: DiagnosisInput["tracked"],
    profile: DiagnosisImport | null = null,
  ) => {
    const result = diagnose(input({ catalog, tracked, import: profile }));
    return [arrayOf(result).practised, topicOf(result, "hash-table").practised];
  };

  it("DGN-50 counts different catalog problems per topic", () => {
    expect(practised([])).toEqual([0, 0]);
    expect(practised([track("two-sum"), track("other", "neetcode.io"), track("odd")])).toEqual([
      2, 1,
    ]);
  });

  it("DGN-50 the same slug on LeetCode and NeetCode is one problem", () => {
    expect(practised([track("two-sum"), track("two-sum", "neetcode.io")])).toEqual([1, 1]);
  });

  it("DGN-18 DGN-50 ignores an unknown slug and another site", () => {
    expect(
      practised([
        track("not-in-catalog"),
        track("not-in-catalog", "neetcode.io"),
        track("two-sum", "example.com"),
        track("constructor"),
      ]),
    ).toEqual([0, 0]);
  });

  it("DGN-50 is never added to solved and never changes the status", () => {
    const profile = imported({ array: 3 });
    const without = arrayOf(diagnose(input({ catalog, import: profile })));
    const withTracked = arrayOf(
      diagnose(input({ catalog, import: profile, tracked: [track("two-sum"), track("other")] })),
    );
    expect(withTracked).toMatchObject({ solved: 3, status: without.status, practised: 2 });
  });
});

describe("metrics", () => {
  it("DGN-51 DGN-52 DGN-53 DGN-54 are plain numbers", () => {
    // Goal 10: targets 10, 5 and 3.
    const result = diagnose(
      input({
        catalog: { problems: [problem("t", ["trie"])] },
        import: imported({
          array: [10, "2026-11-26T12:00:00Z"],
          string: [4, "2026-11-25T12:00:00Z"],
          stack: 5,
          trie: 2,
        }),
        tracked: [track("t")],
      }),
    );
    expect(result.metrics).toStrictEqual({
      coverage: { gaps: 17, total: 21 },
      depth: { reached: 2, total: 21 },
      difficulty: { mediumOrHardShare: 0.5 },
      // array is exactly 30 days old, string 31, trie has a tracked day.
      recency: { recent: 2, total: 21 },
    });
  });

  it("DGN-51 DGN-52 DGN-53 with no import are unknown, never 0; recency still counts", () => {
    const result = diagnose(input({ import: null, tracked: [track("array-0")] }));
    expect(result.metrics).toStrictEqual({
      coverage: "unknown",
      depth: "unknown",
      difficulty: { mediumOrHardShare: "unknown" },
      recency: { recent: 1, total: 21 },
    });
  });

  it("DGN-54 recency is unknown when no topic has a date, never 0", () => {
    const recency = (overrides: Partial<DiagnosisInput>) =>
      diagnose(input(overrides)).metrics.recency;
    expect(recency({})).toBe("unknown");
    expect(recency({ import: null })).toBe("unknown");
    // A tracked row matches nothing in an empty catalog.
    expect(recency({ catalog: { problems: [] }, tracked: [track("array-0")] })).toBe("unknown");
    // One old date is enough: then 0 is a real count.
    expect(recency({ tracked: [track("array-0", "leetcode.com", "2026-01-01")] })).toEqual({
      recent: 0,
      total: 21,
    });
  });

  it("DGN-50 practised is unknown with an empty catalog and 0 with a filled one and no rows", () => {
    const practisedOf = (overrides: Partial<DiagnosisInput>) =>
      new Set(diagnose(input(overrides)).topics.map((t) => t.practised));
    expect(practisedOf({ catalog: { problems: [] }, tracked: [track("array-0")] })).toEqual(
      new Set(["unknown"]),
    );
    expect(practisedOf({})).toEqual(new Set([0]));
  });

  it("DGN-53 the share is over easy + medium + hard, and unknown with nothing solved", () => {
    const share = (easy: number, medium: number, hard: number) =>
      diagnose(input({ import: { ...imported(), solved: { easy, medium, hard, all: 999 } } }))
        .metrics.difficulty.mediumOrHardShare;
    expect(share(1, 2, 1)).toBe(0.75);
    expect(share(5, 0, 0)).toBe(0);
    expect(share(0, 0, 0)).toBe("unknown");
  });
});

describe("days since practiced", () => {
  /** "array" with an imported date and/or tracked days of one of its problems. */
  function dated(
    { imported: at, tracked = [] }: { imported?: string; tracked?: string[] },
    now = "2026-12-26T12:00:00Z",
    timeZone = "UTC",
  ) {
    const result = diagnose(
      input({
        import: imported({ array: [6, at ?? null] }),
        tracked: tracked.map((lastDay) => ({
          domain: "leetcode.com",
          problemSlug: "array-0",
          lastDay,
        })),
        now: new Date(now),
        timeZone,
      }),
    );
    return arrayOf(result);
  }

  it("DGN-23 no known date is unknown, never 0", () => {
    expect(dated({})).toMatchObject({ daysSince: "unknown", stale: false });
  });

  it("DGN-23 the same day is 0", () => {
    expect(dated({ tracked: ["2026-12-26"] })?.daysSince).toBe(0);
    expect(dated({ imported: "2026-12-26T00:00:00Z" })?.daysSince).toBe(0);
  });

  it("DGN-23 takes the most recent of the imported and the tracked dates", () => {
    const older = "2026-12-01T12:00:00Z";
    expect(dated({ imported: older, tracked: ["2026-12-20", "2026-12-10"] })?.daysSince).toBe(6);
    expect(dated({ imported: older, tracked: ["2026-11-01"] })?.daysSince).toBe(25);
  });

  it.each([
    // The instant 2026-12-26T02:00Z is still the 25th in São Paulo, already the 26th in Tokyo.
    ["America/Sao_Paulo", "2026-12-25T02:00:00Z", "2026-12-26T02:00:00Z", 1],
    ["Asia/Tokyo", "2026-12-25T02:00:00Z", "2026-12-26T02:00:00Z", 1],
    ["America/Sao_Paulo", "2026-12-26T02:00:00Z", "2026-12-26T12:00:00Z", 1],
    ["Asia/Tokyo", "2026-12-25T20:00:00Z", "2026-12-26T12:00:00Z", 0],
    ["UTC", "2026-12-25T23:59:00Z", "2026-12-26T00:01:00Z", 1],
  ])("DGN-23 DASH-07 counts calendar days in %s (%s to %s)", (zone, at, now, days) => {
    expect(dated({ imported: at }, now, zone)?.daysSince).toBe(days);
  });

  it.each([
    // New York springs forward on 2026-03-08 (a 23 h day) and falls back on 2026-11-01 (25 h).
    ["2026-03-07T12:00:00Z", "2026-03-09T12:00:00Z", 2],
    ["2026-03-08T04:30:00Z", "2026-03-09T04:30:00Z", 2],
    ["2026-10-31T12:00:00Z", "2026-11-02T12:00:00Z", 2],
    // Month, year and leap day ends.
    ["2026-01-31T12:00:00Z", "2026-02-01T12:00:00Z", 1],
    ["2026-12-31T12:00:00Z", "2027-01-01T12:00:00Z", 1],
    ["2028-02-28T12:00:00Z", "2028-03-01T12:00:00Z", 2],
  ])("DGN-23 whole days across DST and month ends (%s to %s)", (at, now, days) => {
    expect(dated({ imported: at }, now, "America/New_York")?.daysSince).toBe(days);
  });

  it("DGN-23 a date after today counts as 0, never negative", () => {
    expect(dated({ tracked: ["2026-12-28"] })?.daysSince).toBe(0);
    expect(dated({ imported: "2027-01-05T00:00:00Z" })?.daysSince).toBe(0);
  });

  it("DGN-23 works with no import: a tracked day gives days since", () => {
    const result = diagnose(
      input({
        import: null,
        tracked: [{ domain: "leetcode.com", problemSlug: "array-0", lastDay: "2026-12-25" }],
      }),
    );
    expect(arrayOf(result).daysSince).toBe(1);
  });

  it("DGN-24 is stale only after 30 days, and keeps the status", () => {
    expect(dated({ tracked: ["2026-11-26"] })).toMatchObject({
      daysSince: 30,
      stale: false,
      status: "strength",
    });
    expect(dated({ tracked: ["2026-11-25"] })).toMatchObject({
      daysSince: 31,
      stale: true,
      status: "strength",
    });
  });
});

describe("tracked problems and the catalog", () => {
  const catalog = {
    problems: [problem("encode-strings", ["array"]), problem("string-encode", ["trie"])],
  };

  function daysByTopic(domain: string, problemSlug: string) {
    const result = diagnose(input({ catalog, tracked: [track(problemSlug, domain)] }));
    return [arrayOf(result).daysSince, topicOf(result, "trie").daysSince];
  }

  it.each(["leetcode.com", "neetcode.io"])(
    "DGN-16 DGN-23 a slug of %s matches the same catalog slug",
    (domain) => {
      expect(daysByTopic(domain, "string-encode")).toEqual(["unknown", 2]);
      expect(daysByTopic(domain, "encode-strings")).toEqual([2, "unknown"]);
    },
  );

  it.each([
    ["leetcode.com", "not-in-catalog"],
    ["neetcode.io", "not-in-catalog"],
    ["example.com", "string-encode"],
    ["leetcode.com", "constructor"],
  ])("DGN-18 ignores %s %s", (domain, slug) => {
    expect(daysByTopic(domain, slug)).toEqual(["unknown", "unknown"]);
  });

  it("DGN-23 with an empty catalog no tracked row dates a topic; a stored imported date counts", () => {
    const result = diagnose(
      input({
        catalog: { problems: [] },
        import: imported({ array: [6, "2026-12-24T12:00:00Z"] }),
        tracked: [track("string-encode")],
      }),
    );
    expect(arrayOf(result)).toMatchObject({
      daysSince: 2,
      practised: "unknown",
      status: "strength",
    });
    expect(topicOf(result, "trie")).toMatchObject({ daysSince: "unknown", status: "gap" });
  });
});

describe("output", () => {
  it("DGN-26 orders gap, steady, strength, then by name", () => {
    const result = diagnose(input({ import: imported({ array: 6, string: 4, trie: 3 }) }));
    const rows = result.topics.map((t) => [t.name, t.status]);
    expect(rows.slice(0, 2)).toEqual([
      ["Backtracking", "gap"],
      ["Binary Search", "gap"],
    ]);
    expect(rows.slice(-3)).toEqual([
      ["String", "steady"],
      ["Array", "strength"],
      ["Trie", "strength"],
    ]);
  });

  it("DGN-26 with no import, orders by name", () => {
    const names = diagnose(input({ import: null })).topics.map((t) => t.name);
    expect(names).toEqual(DIAGNOSIS_TOPICS.map((t) => t.name).sort());
  });

  it("DGN-25 gives the difficulty counts and the import time, or null", () => {
    expect(diagnose(input())).toMatchObject({
      solvedByDifficulty: { easy: 3, medium: 2, hard: 1, all: 6 },
      importedAt: "2026-12-20T10:00:00Z",
    });
    expect(diagnose(input({ import: null }))).toMatchObject({
      solvedByDifficulty: null,
      importedAt: null,
    });
  });

  it("DGN-21 a topic carries exactly these fields", () => {
    expect(arrayOf(diagnose(input({ import: imported({ array: 6 }) })))).toStrictEqual({
      slug: "array",
      name: "Array",
      group: "core",
      target: 10,
      solved: 6,
      practised: 0,
      status: "strength",
      daysSince: "unknown",
      stale: false,
    });
  });

  it("DGN-20 gives the same output for the same inputs and does not change them", () => {
    const given = input({
      import: imported({ array: [1, "2026-12-01T00:00:00Z"] }),
      tracked: [track("array-0")],
    });
    const copy = structuredClone(given);
    expect(diagnose(given)).toStrictEqual(diagnose(given));
    expect(given).toStrictEqual(copy);
  });
});

describe("weekly summary input", () => {
  /** The diagnosis cut to its "array" topic, so the expected value stays short. */
  const arrayOnly = (result: Diagnosis) => ({ ...result, topics: [arrayOf(result)] });

  it("DGN-32 sends only the listed fields: no slug and no import time", () => {
    const diagnosis = diagnose(input({ import: imported({ array: [6, "2026-11-01T00:00:00Z"] }) }));
    const sent = weeklySummaryInput(arrayOnly(diagnosis));
    expect(sent).toStrictEqual({
      topics: [{ name: "Array", solved: 6, status: "strength", daysSince: 55, stale: true }],
      solvedByDifficulty: { easy: 3, medium: 2, hard: 1, all: 6 },
    });
    expect(WeeklySummaryInputSchema.parse(sent)).toStrictEqual(sent);
  });

  it("DGN-31 DGN-32 the target, group, practised count and metrics never reach the provider", () => {
    const diagnosis = diagnose(
      input({ goal: 77, import: imported({ array: 6 }), tracked: [track("array-0")] }),
    );
    const sent = weeklySummaryInput(diagnosis);
    expect(sent?.topics).toHaveLength(21);
    expect(Object.keys(sent ?? {}).sort()).toEqual(["solvedByDifficulty", "topics"]);
    for (const topic of sent?.topics ?? []) {
      expect(Object.keys(topic).sort()).toEqual(["daysSince", "name", "solved", "stale", "status"]);
    }
    expect(JSON.stringify(sent)).not.toMatch(/target|group|practised|metrics|goal|77/);
    expect(WeeklySummaryInputSchema.safeParse(sent).success).toBe(true);
  });

  it("DGN-32 drops fields the caller's rows carry beyond the difficulty counts", () => {
    const profile = imported({ array: 6 });
    const solved = { ...profile.solved, username: "someone" };
    const sent = weeklySummaryInput(diagnose(input({ import: { ...profile, solved } })));
    expect(WeeklySummaryInputSchema.safeParse(sent).success).toBe(true);
  });

  it("DGN-23 DGN-32 sends unknown with no import, never 0", () => {
    const sent = weeklySummaryInput(arrayOnly(diagnose(input({ import: null }))));
    expect(sent).toStrictEqual({
      topics: [
        {
          name: "Array",
          solved: "unknown",
          status: "not_enough_data",
          daysSince: "unknown",
          stale: false,
        },
      ],
      solvedByDifficulty: "unknown",
    });
    expect(WeeklySummaryInputSchema.safeParse(sent).success).toBe(true);
  });

  it("DGN-32 with no topic there is nothing to send", () => {
    expect(weeklySummaryInput({ ...diagnose(input()), topics: [] })).toBeNull();
  });

  it("DGN-32 sends at most the 100 topics the schema takes, gaps first", () => {
    const diagnosis = diagnose(input());
    const topics = Array.from({ length: 101 }, () => arrayOf(diagnosis));
    const sent = weeklySummaryInput({ ...diagnosis, topics });
    expect(sent?.topics).toHaveLength(100);
    expect(WeeklySummaryInputSchema.safeParse(sent).success).toBe(true);
  });
});
