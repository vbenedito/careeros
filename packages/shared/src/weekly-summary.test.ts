import { describe, expect, it } from "vitest";
import {
  AiNoticeOffRequestSchema,
  AiNoticeRequestSchema,
  type WeeklySummaryInput,
  WeeklySummaryInputSchema,
  WeeklySummaryOutputSchema,
  WeeklySummaryReplySchema,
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

describe("weekly summary routes (DGN-30, DGN-31)", () => {
  it("DGN-30 DGN-35 the reply is one of six outcomes, each with its own fields only", () => {
    const valid = (reply: unknown) => WeeklySummaryReplySchema.safeParse(reply).success;
    const at = "2026-12-27T10:00:00.000Z";
    expect(valid({ status: "ready", paragraph: "Do graphs.", createdAt: at })).toBe(true);
    expect(valid({ status: "not_due", nextAt: at })).toBe(true);
    expect(valid({ status: "notice", provider: "openai" })).toBe(true);
    for (const status of ["no_data", "busy", "unavailable"]) {
      expect(valid({ status }), status).toBe(true);
      expect(valid({ status, paragraph: "Do graphs." }), status).toBe(false);
    }
    for (const reply of [
      { status: "ready", createdAt: at },
      { status: "ready", paragraph: "x".repeat(601), createdAt: at },
      { status: "not_due", nextAt: "tomorrow" },
      { status: "retry_wait" },
      { status: "notice" },
      { status: "notice", provider: "someone" },
    ]) {
      expect(valid(reply)).toBe(false);
    }
  });

  it("DGN-31 DGN-57 the notice request names the one feature and a known provider, nothing else", () => {
    const valid = (body: unknown) => AiNoticeRequestSchema.safeParse(body).success;
    const good = { feature: "weekly_summary", provider: "anthropic" };
    expect(valid(good)).toBe(true);
    expect(valid({ ...good, provider: "openai" })).toBe(true);
    for (const body of [
      {},
      { feature: "weekly_summary" },
      { ...good, provider: "someone" },
      { ...good, feature: "code_review" },
      { ...good, userId: "x" },
    ])
      expect(valid(body)).toBe(false);
  });

  it("DGN-36 the request that turns the summary off names the feature only", () => {
    const valid = (body: unknown) => AiNoticeOffRequestSchema.safeParse(body).success;
    expect(valid({ feature: "weekly_summary" })).toBe(true);
    for (const body of [{}, { feature: "code_review" }, { feature: "weekly_summary", userId: "x" }])
      expect(valid(body)).toBe(false);
  });
});
