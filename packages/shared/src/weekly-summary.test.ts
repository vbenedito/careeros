import { describe, expect, it } from "vitest";
import {
  type WeeklySummaryInput,
  WeeklySummaryInputSchema,
  WeeklySummaryOutputSchema,
} from "./weekly-summary";

const topic: WeeklySummaryInput["topics"][number] = {
  name: "Graph",
  solved: 3,
  status: "gap",
  daysSince: 41,
  stale: true,
};
const input: WeeklySummaryInput = {
  topics: [topic],
  solvedByDifficulty: { easy: 10, medium: 5, hard: 1, all: 16 },
};
const ok = (value: unknown) => WeeklySummaryInputSchema.safeParse(value).success;

describe("weekly summary schemas (DGN-32, DGN-33)", () => {
  it("DGN-32 accepts the diagnosis numbers, with unknown where there is no data", () => {
    expect(ok(input)).toBe(true);
    expect(
      ok({
        topics: [{ ...topic, solved: "unknown", status: "not_enough_data", daysSince: "unknown" }],
        solvedByDifficulty: "unknown",
      }),
    ).toBe(true);
  });

  it("DGN-32 refuses any extra field: email, user id, username, slug, title", () => {
    for (const field of ["email", "userId", "username", "slug", "title"]) {
      expect(ok({ ...input, [field]: "x" }), field).toBe(false);
      expect(ok({ ...input, topics: [{ ...topic, [field]: "x" }] }), field).toBe(false);
      expect(
        ok({ ...input, solvedByDifficulty: { easy: 1, medium: 1, hard: 1, all: 3, [field]: "x" } }),
        field,
      ).toBe(false);
    }
  });

  it("DGN-32 refuses wrong values and lists without a limit", () => {
    for (const bad of [
      { solved: -1 },
      { solved: 1.5 },
      { daysSince: null },
      { status: "great" },
      { name: "" },
      { name: "x".repeat(61) },
    ])
      expect(ok({ ...input, topics: [{ ...topic, ...bad }] }), JSON.stringify(bad)).toBe(false);
    expect(ok({ ...input, topics: [] })).toBe(false);
    expect(ok({ ...input, topics: Array(101).fill(topic) })).toBe(false);
  });

  it("DGN-33 the output is one paragraph of 1 to 600 characters and nothing else", () => {
    const out = (value: unknown) => WeeklySummaryOutputSchema.safeParse(value).success;
    expect(out({ paragraph: "a" })).toBe(true);
    expect(out({ paragraph: "a".repeat(600) })).toBe(true);
    for (const bad of [
      { paragraph: "a".repeat(601) },
      { paragraph: "" },
      { paragraph: "  " },
      { paragraph: 1 },
      { paragraph: "a", link: "x" },
      {},
      "a",
      null,
    ])
      expect(out(bad), JSON.stringify(bad)?.slice(0, 40)).toBe(false);
  });
});
