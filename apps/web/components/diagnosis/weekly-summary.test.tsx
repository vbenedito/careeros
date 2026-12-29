// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeZoneGate } from "@/components/dashboard/time-zone-sync";
import { AI_LABEL, noticeText } from "@/lib/diagnosis/summary-view";
import { WeeklySummary } from "./weekly-summary";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const NOTICE_TEXT = noticeText("anthropic");
let calls: string[] = [];
let bodies: unknown[] = [];
/** One reply per request, in order; `null` is a network error. */
let replies: ([number, unknown] | null)[] = [];
const ready = (paragraph: string): [number, unknown] => [
  200,
  { status: "ready", paragraph, createdAt: "2026-12-28T10:00:00Z" },
];
const notice: [number, unknown] = [200, { status: "notice", provider: "anthropic" }];

beforeEach(() => {
  calls = [];
  bodies = [];
  replies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url}`);
      bodies.push(typeof init.body === "string" ? JSON.parse(init.body) : null);
      const next = replies.shift();
      if (next === null || next === undefined) throw new TypeError("offline");
      return new Response(JSON.stringify(next[1]), { status: next[0] });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // biome-ignore lint/suspicious/noDocumentCookie: reset between tests
  document.cookie = "tz=; max-age=0; path=/";
});

const SUMMARY = "POST /api/diagnosis/summary";

describe("this week's summary", () => {
  it("DGN-28 DGN-34 shows loading, then the paragraph with the AI label, after one request", async () => {
    replies = [ready("Focus on graphs.")];
    render(
      <StrictMode>
        <WeeklySummary />
      </StrictMode>,
    );
    expect(screen.getByRole("status").textContent).toBe("Loading this week's summary…");
    await screen.findByText("Focus on graphs.");
    expect(screen.getByText(AI_LABEL)).toBeTruthy();
    expect(calls).toEqual([SUMMARY]);
  });

  it("DGN-34 markup in the paragraph is shown as text", async () => {
    replies = [ready("<b>bold</b> [link](https://example.test)")];
    const { container } = render(<WeeklySummary />);
    await screen.findByText("<b>bold</b> [link](https://example.test)");
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
  });

  it("DGN-31 the notice: nothing is sent before Continue; then the notice, then the summary", async () => {
    replies = [notice, [200, { accepted: true }], ready("Done.")];
    render(<WeeklySummary />);
    await screen.findByText(NOTICE_TEXT);
    expect(calls).toEqual([SUMMARY]);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("Done.");
    expect(calls).toEqual([SUMMARY, "POST /api/ai/notice", SUMMARY]);
    expect(document.activeElement).toBe(screen.getByRole("status"));
  });

  it("DGN-57 the notice names the provider in use, and Continue sends the one on the screen", async () => {
    const openai: [number, unknown] = [200, { status: "notice", provider: "openai" }];
    // The provider changed after the page was opened: the old acceptance does not count.
    replies = [
      notice,
      [200, { accepted: true }],
      openai,
      [200, { accepted: true }],
      ready("Done."),
    ];
    render(<WeeklySummary />);
    await screen.findByText(/to Anthropic, our AI provider/);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText(/to OpenAI, our AI provider/);
    expect(screen.queryByText(/Anthropic/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("Done.");
    expect(bodies.filter(Boolean)).toEqual([
      { feature: "weekly_summary", provider: "anthropic" },
      { feature: "weekly_summary", provider: "openai" },
    ]);
  });

  it("DGN-31 while writing, a status says so", async () => {
    let release: (value: Response) => void = () => {};
    replies = [notice, [200, { accepted: true }]];
    render(<WeeklySummary />);
    await screen.findByText(NOTICE_TEXT);
    const first = vi.mocked(fetch);
    first.mockImplementationOnce(async () => new Response('{"accepted":true}'));
    first.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Writing this week's summary…"),
    );
    release(new Response('{"status":"unavailable"}'));
    await screen.findByText(/isn't available right now/);
  });

  it("DGN-31 Not now stores nothing and hides the notice for this view", async () => {
    replies = [notice];
    render(<WeeklySummary />);
    await screen.findByText(NOTICE_TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText(NOTICE_TEXT)).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("asked again on your next visit");
    expect(calls).toEqual([SUMMARY]);
  });

  it("DGN-31 a failed Continue keeps the notice and sends no summary request", async () => {
    replies = [notice, [500, { error: "INTERNAL" }]];
    render(<WeeklySummary />);
    await screen.findByText(NOTICE_TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't save your choice. Try again in a moment.",
    );
    expect(screen.getByText(NOTICE_TEXT)).toBeTruthy();
    expect(calls).toEqual([SUMMARY, "POST /api/ai/notice"]);
  });

  it("DGN-35 a network error shows the failure text; 401 the session text", async () => {
    replies = [null];
    render(<WeeklySummary />);
    await screen.findByText(
      "This week's summary isn't available right now. Your numbers below are up to date.",
    );
    cleanup();
    replies = [[401, { error: "NOT_AUTHENTICATED" }]];
    render(<WeeklySummary />);
    await screen.findByText("Your session ended. Sign in again.");
  });

  it("DGN-28 DASH-07 a first visit asks nothing from the hidden UTC page", async () => {
    render(
      <TimeZoneGate status="unresolved" skeleton={<p>skeleton</p>}>
        <WeeklySummary />
      </TimeZoneGate>,
    );
    await screen.findByText("skeleton");
    expect(calls).toEqual([]);
  });

  it("DGN-28 DASH-07 with the zone known, or not detectable, it asks once", async () => {
    replies = [ready("One.")];
    render(
      <TimeZoneGate status="fallback" skeleton={<p>skeleton</p>}>
        <WeeklySummary />
      </TimeZoneGate>,
    );
    await screen.findByText("One.");
    cleanup();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue(
      {} as Intl.ResolvedDateTimeFormatOptions,
    );
    calls = [];
    replies = [ready("Two.")];
    render(
      <TimeZoneGate status="unresolved" skeleton={<p>skeleton</p>}>
        <WeeklySummary />
      </TimeZoneGate>,
    );
    await screen.findByText("Two.");
    expect(calls).toEqual([SUMMARY]);
    vi.restoreAllMocks();
  });
});
