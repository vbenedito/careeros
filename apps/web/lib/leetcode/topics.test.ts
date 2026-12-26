import { LeetCodeProfileReplySchema, LeetCodeRecentReplySchema } from "@careeros/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { catalogRows, profileReply, recentReply } from "./fixtures";
import { importCounts } from "./topics";

const profile = LeetCodeProfileReplySchema.parse(profileReply);
const recent = LeetCodeRecentReplySchema.parse(recentReply);

describe("what an import stores", () => {
  it("DGN-10 the four counts and, per tag of the reply, the count and the latest known date", () => {
    expect(importCounts(profile, recent, catalogRows)).toEqual({
      easy: 2111,
      medium: 1777,
      hard: 433,
      all: 4321,
      topics: [
        { topic_slug: "dynamic-programming", solved: 917, last_accepted_at: null },
        { topic_slug: "hash-table", solved: 611, last_accepted_at: "2025-12-29T09:20:00.000Z" },
        { topic_slug: "array", solved: 1234, last_accepted_at: "2025-12-29T09:20:00.000Z" },
        { topic_slug: "string", solved: 0, last_accepted_at: null },
      ],
    });
  });

  it("DGN-10 DGN-18 with an empty catalog every date is null", () => {
    expect(importCounts(profile, recent, []).topics.map((t) => t.last_accepted_at)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it("DGN-10 a tag that appears twice gives one topic with the larger count, in any order", () => {
    // `advanced` is read before `fundamental`, which has array = 1234.
    for (const [other, expected] of [
      [2, 1234],
      [5000, 5000],
    ] as const) {
      const twice = structuredClone(profile);
      twice.data.matchedUser.tagProblemCounts.advanced.push({
        tagSlug: "array",
        problemsSolved: other,
      });
      const topics = importCounts(twice, recent, catalogRows).topics;
      expect(topics.filter((t) => t.topic_slug === "array")).toEqual([
        { topic_slug: "array", solved: expected, last_accepted_at: "2025-12-29T09:20:00.000Z" },
      ]);
    }
  });
});
