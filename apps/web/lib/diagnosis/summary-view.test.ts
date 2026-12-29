import { describe, expect, it } from "vitest";
import { noticeText, summaryFailure, summaryState, UNAVAILABLE_TEXT } from "./summary-view";

describe("weekly summary view-model", () => {
  it("DGN-31 DGN-57 the notice is word for word the spec's, with the provider in use", () => {
    const text = (name: string) =>
      `This summary is written by AI. To write it, CareerOS sends your numbers (solved counts per topic and per difficulty, each topic's status and days since practice) to ${name}, our AI provider. It sends no email, name or LeetCode username.`;
    expect(noticeText("anthropic")).toBe(text("Anthropic"));
    expect(noticeText("openai")).toBe(text("OpenAI"));
  });

  it("DGN-30 DGN-35 every reply has its own state and text", () => {
    const text = (reply: Parameters<typeof summaryState>[0]) => {
      const state = summaryState(reply, "UTC");
      return state.kind === "message" ? state.text : state.kind;
    };
    expect(text({ status: "ready", paragraph: "p", createdAt: "2026-12-28T00:00:00Z" })).toBe(
      "ready",
    );
    expect(text({ status: "notice", provider: "openai" })).toBe("notice");
    expect(text({ status: "not_due", nextAt: "2027-01-03T10:00:00Z" })).toBe(
      "The next summary is due on Jan 3, 2027. Open this page after that day.",
    );
    expect(text({ status: "no_data" })).toContain("There isn't enough data for a summary yet.");
    expect(text({ status: "busy" })).toContain("being written in another window");
    expect(text({ status: "unavailable" })).toBe(
      "This week's summary isn't available right now. Your numbers below are up to date.",
    );
  });

  it("DGN-35 a failed request: the failure text; 401 says the session ended", () => {
    for (const status of [null, 404, 500]) {
      expect(summaryFailure(status)).toEqual({ kind: "message", text: UNAVAILABLE_TEXT });
    }
    expect(summaryFailure(401)).toEqual({
      kind: "message",
      text: "Your session ended. Sign in again.",
    });
  });
});
