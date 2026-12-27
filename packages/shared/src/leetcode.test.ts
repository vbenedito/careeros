import { describe, expect, it } from "vitest";
import {
  LeetCodeProfileReplySchema,
  LeetCodeRecentReplySchema,
  LeetCodeUsernameRequestSchema,
} from "./leetcode";

const counts = [
  { difficulty: "All", count: 6 },
  { difficulty: "Easy", count: 3 },
  { difficulty: "Medium", count: 2 },
  { difficulty: "Hard", count: 1 },
];
const profile = (acSubmissionNum: unknown = counts, tags: unknown = []) => ({
  data: {
    matchedUser: {
      submitStatsGlobal: { acSubmissionNum },
      tagProblemCounts: { advanced: [], intermediate: [], fundamental: tags },
    },
  },
});

describe("LeetCode reply schemas", () => {
  it("DGN-09 DGN-10 a valid profile keeps only the counts, extra fields are dropped", () => {
    const reply = profile(counts, [{ tagSlug: "array", problemsSolved: 4, tagName: "Array" }]);
    const parsed = LeetCodeProfileReplySchema.parse(reply);
    expect(parsed.data.matchedUser.tagProblemCounts.fundamental).toEqual([
      { tagSlug: "array", problemsSolved: 4 },
    ]);
  });

  it("DGN-09 GraphQL errors, a missing difficulty or a wrong type fail", () => {
    for (const reply of [
      { ...profile(), errors: [{ message: "x" }] },
      profile(counts.slice(1)),
      profile([...counts, { difficulty: "All", count: 1 }]),
      profile(counts, [{ tagSlug: "array", problemsSolved: "4" }]),
      profile(counts, [{ tagSlug: "Not A Slug", problemsSolved: 4 }]),
      profile(counts, [{ tagSlug: "array", problemsSolved: -1 }]),
      { data: { matchedUser: null } },
      {},
    ]) {
      expect(LeetCodeProfileReplySchema.safeParse(reply).success).toBe(false);
    }
  });

  it("DGN-07 DGN-09 at most 20 recent submissions, timestamps are seconds as strings", () => {
    const item = { titleSlug: "two-sum", timestamp: "1767000000" };
    const reply = (list: unknown) => ({ data: { recentAcSubmissionList: list } });
    expect(LeetCodeRecentReplySchema.safeParse(reply(Array(20).fill(item))).success).toBe(true);
    for (const list of [Array(21).fill(item), [{ ...item, timestamp: 1767000000 }], null]) {
      expect(LeetCodeRecentReplySchema.safeParse(reply(list)).success).toBe(false);
    }
  });

  it("DGN-10 DGN-18 a recent entry whose slug is not a problem slug is skipped, not fatal", () => {
    const entry = (titleSlug: string) => ({ titleSlug, timestamp: "1767000000" });
    const list = ["two-sum", "Not A Slug", "a".repeat(101), "a".repeat(100), ""].map(entry);
    const parsed = LeetCodeRecentReplySchema.parse({ data: { recentAcSubmissionList: list } });
    expect(parsed.data.recentAcSubmissionList.map((e) => e.titleSlug)).toEqual([
      "two-sum",
      "a".repeat(100),
    ]);
  });

  it("DGN-09 at most 200 distinct tags over the three levels together", () => {
    const tags = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => ({ tagSlug: `t${from + i}`, problemsSolved: 1 }));
    const ok = (advanced: object[], intermediate: object[], fundamental: object[]) => {
      const reply = profile(counts, fundamental);
      Object.assign(reply.data.matchedUser.tagProblemCounts, { advanced, intermediate });
      return LeetCodeProfileReplySchema.safeParse(reply).success;
    };
    expect(ok(tags(0, 100), tags(100, 200), [])).toBe(true);
    // Repeated tags count once.
    expect(ok(tags(0, 150), tags(0, 150), tags(150, 200))).toBe(true);
    expect(ok(tags(0, 100), tags(100, 200), tags(200, 201))).toBe(false);
    expect(ok([], [], tags(0, 201))).toBe(false);
  });

  it("DGN-01 the username request takes the pattern up to 30 characters and nothing else", () => {
    const ok = (body: unknown) => LeetCodeUsernameRequestSchema.safeParse(body).success;
    expect(ok({ username: "a_B-9" })).toBe(true);
    expect(ok({ username: "a".repeat(30) })).toBe(true);
    for (const username of ["", "a".repeat(31), "a b", "a/b", " a", 5]) {
      expect(ok({ username })).toBe(false);
    }
    expect(ok({ username: "a", userId: "other" })).toBe(false);
  });
});
