/**
 * Diagnosis rules (specs/v2/01-diagnosis.md §4.3, acceptance criterion 8). All data is made up.
 */
import { describe, expect, it } from "vitest";
import {
  type DiagnosisCatalog,
  type DiagnosisImport,
  type DiagnosisInput,
  diagnose,
  topicShare,
  weeklySummaryInput,
} from "./diagnosis";
import { WeeklySummaryInputSchema } from "./weekly-summary";

type CatalogProblem = DiagnosisCatalog["problems"][number];

function problem(slug: string, topicSlugs: string[], extra: Partial<CatalogProblem> = {}) {
  return {
    slug,
    difficulty: "Easy" as const,
    topicSlugs,
    neetcode250: true,
    neetcodeSlug: null,
    ...extra,
  };
}

/** `target` NeetCode 250 problems tagged `tag`. */
function problems(tag: string, target: number) {
  return Array.from({ length: target }, (_, i) => problem(`${tag}-${i}`, [tag]));
}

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
    catalog: { topics: [{ slug: "array", name: "Array" }], problems: problems("array", 10) },
    import: imported(),
    tracked: [],
    now: new Date("2026-12-26T12:00:00Z"),
    timeZone: "UTC",
    ...overrides,
  };
}

/** The diagnosis of the single topic "array" with a NeetCode 250 target of `target`. */
function arrayTopic(target: number, solved: number) {
  const result = diagnose(
    input({
      catalog: { topics: [{ slug: "array", name: "Array" }], problems: problems("array", target) },
      import: imported({ array: solved }),
    }),
  );
  return result.topics[0];
}

/** One problem per topic, so 1 solved is Strength and 0 a Gap. */
function catalogOf(...names: string[]): DiagnosisCatalog {
  const slugs = names.map((name) => name.toLowerCase().replaceAll(" ", "-"));
  return {
    topics: names.map((name, i) => ({ slug: slugs[i] as string, name })),
    problems: slugs.map((slug) => problem(`p-${slug}`, [slug])),
  };
}

describe("topics and status", () => {
  it("DGN-22 the share is solved / target, capped at 1", () => {
    expect(topicShare(6, 10)).toBe(0.6);
    expect(topicShare(25, 10)).toBe(1);
  });

  it.each([
    [10, 6, "strength"],
    [5, 3, "strength"],
    [100, 60, "strength"],
    [10, 25, "strength"],
    [100, 59, "steady"],
    [20, 7, "steady"],
    [60, 21, "steady"],
    [100, 35, "steady"],
    [100, 34, "gap"],
    [10, 0, "gap"],
  ] as const)("DGN-22 target %i with %i solved is %s", (target, solved, status) => {
    expect(arrayTopic(target, solved)).toMatchObject({ slug: "array", solved, status });
  });

  it("DGN-22 lists only tags of the NeetCode 250, counting a repeated tag once", () => {
    const result = diagnose(
      input({
        catalog: {
          topics: [
            { slug: "array", name: "Array" },
            { slug: "trie", name: "Trie" },
            { slug: "math", name: "Math" },
          ],
          problems: [
            problem("a", ["array", "array"]),
            problem("b", ["array"]),
            problem("c", ["trie"], { neetcode250: false }),
          ],
        },
        import: imported({ array: 1, trie: 5, math: 5 }),
      }),
    );
    // Target 2, not 3: 1/2 is Steady (1/3 would be a Gap).
    expect(result.topics.map((t) => [t.slug, t.status])).toEqual([["array", "steady"]]);
  });

  it("DGN-22 a listed tag missing from the import has 0 solved and is a gap", () => {
    expect(diagnose(input({ import: imported({}) })).topics[0]).toMatchObject({
      solved: 0,
      status: "gap",
    });
  });

  it("DGN-13 DGN-22 with no import, solved is unknown and the status not_enough_data", () => {
    const result = diagnose(
      input({
        import: null,
        tracked: [{ domain: "leetcode.com", problemSlug: "array-0", lastDay: "2026-12-25" }],
      }),
    );
    expect(result.topics[0]).toMatchObject({ solved: "unknown", status: "not_enough_data" });
  });
});

describe("days since practiced", () => {
  /** "array" with an imported date and/or tracked days of one of its problems. */
  function dated(
    { imported: at, tracked = [] }: { imported?: string; tracked?: string[] },
    now = "2026-12-26T12:00:00Z",
    timeZone = "UTC",
  ) {
    return diagnose(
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
    ).topics[0];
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
    expect(result.topics[0]?.daysSince).toBe(1);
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

describe("tracked problems and the catalog link", () => {
  const catalog: DiagnosisCatalog = {
    topics: [
      { slug: "array", name: "Array" },
      { slug: "trie", name: "Trie" },
    ],
    problems: [
      problem("encode-strings", ["array"], { neetcodeSlug: "string-encode" }),
      // Its LeetCode slug is the NeetCode slug linked above: the link wins on NeetCode.
      problem("string-encode", ["trie"]),
      problem("outside-list", ["trie"], { neetcode250: false }),
    ],
  };

  function daysByTopic(domain: string, problemSlug: string) {
    const result = diagnose(
      input({ catalog, tracked: [{ domain, problemSlug, lastDay: "2026-12-24" }] }),
    );
    return Object.fromEntries(result.topics.map((t) => [t.slug, t.daysSince]));
  }

  it("DGN-23 a LeetCode slug matches the catalog slug", () => {
    expect(daysByTopic("leetcode.com", "string-encode")).toEqual({ array: "unknown", trie: 2 });
  });

  it("DGN-16 DGN-23 a NeetCode slug linked in the catalog gives a date to the LeetCode topics", () => {
    expect(daysByTopic("neetcode.io", "string-encode")).toEqual({ array: 2, trie: "unknown" });
  });

  it("DGN-23 a NeetCode slug with no link matches the same slug", () => {
    expect(daysByTopic("neetcode.io", "encode-strings")).toEqual({ array: 2, trie: "unknown" });
  });

  it("DGN-23 a problem outside the NeetCode 250 still dates its listed topics", () => {
    expect(daysByTopic("leetcode.com", "outside-list")).toEqual({ array: "unknown", trie: 2 });
  });

  it.each([
    ["leetcode.com", "not-in-catalog"],
    ["neetcode.io", "not-in-catalog"],
    ["example.com", "string-encode"],
    ["leetcode.com", "constructor"],
  ])("DGN-18 ignores %s %s", (domain, slug) => {
    expect(daysByTopic(domain, slug)).toEqual({ array: "unknown", trie: "unknown" });
  });
});

describe("output", () => {
  it("DGN-26 orders gap, steady, strength, then by name", () => {
    // Slugs sort opposite to the names, and "beta" < "Zeta" only when case does not decide.
    const catalog: DiagnosisCatalog = {
      topics: [
        { slug: "a", name: "Zeta" },
        { slug: "b", name: "Steady One" },
        { slug: "y", name: "Alpha" },
        { slug: "z", name: "beta" },
      ],
      problems: [
        ...problems("a", 1),
        ...problems("b", 2),
        ...problems("y", 1),
        ...problems("z", 1),
      ],
    };
    const result = diagnose(input({ catalog, import: imported({ b: 1, y: 1 }) }));
    expect(result.topics.map((t) => [t.name, t.status])).toEqual([
      ["beta", "gap"],
      ["Zeta", "gap"],
      ["Steady One", "steady"],
      ["Alpha", "strength"],
    ]);
  });

  it("DGN-26 equal names are ordered by slug", () => {
    const catalog: DiagnosisCatalog = {
      topics: [
        { slug: "y", name: "Same" },
        { slug: "x", name: "Same" },
      ],
      problems: [...problems("y", 1), ...problems("x", 1)],
    };
    const result = diagnose(input({ catalog }));
    expect(result.topics.map((t) => t.slug)).toEqual(["x", "y"]);
  });

  it("DGN-26 with no import, orders by name", () => {
    const result = diagnose(input({ catalog: catalogOf("Trie", "Array", "Math"), import: null }));
    expect(result.topics.map((t) => t.name)).toEqual(["Array", "Math", "Trie"]);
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
    expect(diagnose(input({ import: imported({ array: 6 }) })).topics).toStrictEqual([
      {
        slug: "array",
        name: "Array",
        solved: 6,
        status: "strength",
        daysSince: "unknown",
        stale: false,
      },
    ]);
  });

  it("DGN-20 gives the same output for the same inputs and does not change them", () => {
    const given = input({
      catalog: catalogOf("Trie", "Array"),
      import: imported({ array: [1, "2026-12-01T00:00:00Z"] }),
      tracked: [{ domain: "leetcode.com", problemSlug: "p-trie", lastDay: "2026-12-01" }],
    });
    const copy = structuredClone(given);
    expect(diagnose(given)).toStrictEqual(diagnose(given));
    expect(given).toStrictEqual(copy);
  });
});

describe("weekly summary input", () => {
  it("DGN-32 sends only the listed fields: no slug and no import time", () => {
    const diagnosis = diagnose(input({ import: imported({ array: [6, "2026-11-01T00:00:00Z"] }) }));
    const sent = weeklySummaryInput(diagnosis);
    expect(sent).toStrictEqual({
      topics: [{ name: "Array", solved: 6, status: "strength", daysSince: 55, stale: true }],
      solvedByDifficulty: { easy: 3, medium: 2, hard: 1, all: 6 },
    });
    expect(WeeklySummaryInputSchema.parse(sent)).toStrictEqual(sent);
  });

  it("DGN-32 drops fields the caller's rows carry beyond the difficulty counts", () => {
    const profile = imported({ array: 6 });
    const solved = { ...profile.solved, username: "someone" };
    const sent = weeklySummaryInput(diagnose(input({ import: { ...profile, solved } })));
    expect(WeeklySummaryInputSchema.safeParse(sent).success).toBe(true);
  });

  it("DGN-23 DGN-32 sends unknown with no import, never 0", () => {
    const sent = weeklySummaryInput(diagnose(input({ import: null })));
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

  it("DGN-32 with an empty catalog there is nothing to send", () => {
    const empty = diagnose(input({ catalog: { topics: [], problems: [] } }));
    expect(empty.topics).toEqual([]);
    expect(weeklySummaryInput(empty)).toBeNull();
  });

  it("DGN-32 sends at most the 100 topics the schema takes, gaps first", () => {
    const names = Array.from({ length: 101 }, (_, i) => `Topic ${String(i).padStart(3, "0")}`);
    const profile = imported({ "topic-000": 1 });
    const sent = weeklySummaryInput(
      diagnose(input({ catalog: catalogOf(...names), import: profile })),
    );
    expect(WeeklySummaryInputSchema.safeParse(sent).success).toBe(true);
    expect(sent?.topics).toHaveLength(100);
    expect(sent?.topics.map((t) => t.name)).not.toContain("Topic 000");
  });
});
