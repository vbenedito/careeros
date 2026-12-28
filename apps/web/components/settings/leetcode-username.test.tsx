// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeetCodeUsername, WeeklySummarySwitch } from "./leetcode-username";

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: nav.refresh }) }));

let calls: { line: string; body: unknown }[] = [];
let reply: [number, unknown] = [200, {}];
beforeEach(() => {
  calls = [];
  nav.refresh.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        line: `${init.method} ${url}`,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      return new Response(JSON.stringify(reply[1]), { status: reply[0] });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LATER = new Date(Date.now() + 3600_000).toISOString();
const card = (over: Partial<Parameters<typeof LeetCodeUsername>[0]> = {}) =>
  render(
    <LeetCodeUsername
      username="someone"
      importedAt="2026-12-27T10:00:00Z"
      nextImportAt={null}
      importEnabled
      {...over}
    />,
  );
const empty = { username: null, importedAt: null };
const field = () => screen.getByLabelText<HTMLInputElement>("LeetCode username");
const button = (name: string) => screen.getByRole("button", { name });
const save = (value: string) => {
  fireEvent.change(field(), { target: { value } });
  fireEvent.click(button("Save"));
};

describe("LeetCode username card", () => {
  it("DASH-20 DGN-02 DGN-47 empty: the field, the public data note, no Import again or Remove", () => {
    card(empty);
    expect(
      screen.getByText(
        "Public profile only. No password. CareerOS reads solved counts and the last 20 accepted problems. It doesn't check that the profile is yours.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Import again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove username" })).toBeNull();
  });

  it("DGN-01 a name the server would refuse is not sent; the field takes the focus", () => {
    card(empty);
    save("not a name");
    expect(screen.getByRole("alert").textContent).toContain("Use 1 to 30 letters");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field());
    expect(calls).toEqual([]);
  });

  it("DGN-04 DGN-47 Save imports, says so in a status and refreshes", async () => {
    reply = [200, { saved: true, import: { status: "imported" } }];
    card(empty);
    save(" someone ");
    expect(screen.getByRole("status").textContent).toContain("importing your profile");
    await screen.findByText("Profile imported.");
    expect(calls).toEqual([{ line: "PUT /api/settings/leetcode", body: { username: "someone" } }]);
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("DASH-20 saved with an import: its time, and what another username would delete", () => {
    card();
    expect(screen.getByTestId("leetcode-last-import").textContent).toMatch(
      /^Last import: Dec 27, 2026/,
    );
    expect(
      screen.getByText(
        "Saving another username deletes the imported numbers and your weekly summary.",
      ),
    ).toBeTruthy();
    cleanup();
    card({ importedAt: null });
    expect(screen.getByTestId("leetcode-last-import").textContent).toBe(
      "Saved. Nothing imported yet.",
    );
  });

  it("DGN-05 during the cooldown Import again is disabled with the time; Save still works", async () => {
    reply = [200, { saved: true, import: { status: "cooldown", nextAllowedAt: LATER } }];
    card({ nextImportAt: LATER });
    expect(button("Import again").getAttribute("aria-disabled")).toBe("true");
    expect(button("Import again").hasAttribute("disabled")).toBe(false);
    fireEvent.click(button("Import again"));
    expect(calls).toEqual([]);
    expect(screen.getByTestId("leetcode-next-import").textContent).toContain(
      "Next import possible:",
    );
    expect(screen.getByTestId("leetcode-next-import").textContent).toContain(
      "Saving a username won't start one earlier.",
    );
    save("other");
    await screen.findByText(/^Username saved\. No import ran\./);
    expect(calls).toHaveLength(1);
  });

  it("DGN-05 a refusal on Import again disables the button with the time of the reply", async () => {
    reply = [200, { import: { status: "attempts", nextAllowedAt: LATER } }];
    card();
    fireEvent.click(button("Import again"));
    await screen.findByText(/^Too many import tries in 24 hours\./);
    expect(button("Import again").getAttribute("aria-disabled")).toBe("true");
    expect(calls[0]?.line).toBe("POST /api/settings/leetcode/import");
  });

  it("DGN-05 when the shown time passes, Import again works without a reload", async () => {
    vi.useFakeTimers();
    reply = [200, { import: { status: "imported" } }];
    card({ nextImportAt: new Date(Date.now() + 60_000).toISOString() });
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(button("Import again").getAttribute("aria-disabled")).toBe("false");
    expect(screen.queryByTestId("leetcode-next-import")).toBeNull();
    fireEvent.click(button("Import again"));
    await act(() => vi.runAllTimersAsync());
    expect(calls).toHaveLength(1);
    vi.useRealTimers();
  });

  it('DASH-20 after a save that imported, "Nothing imported yet" is not shown beside it', async () => {
    reply = [200, { saved: true, import: { status: "imported" } }];
    card(empty);
    save("someone");
    await screen.findByText("Profile imported.");
    expect(screen.queryByText("Saved. Nothing imported yet.")).toBeNull();
  });

  it("DASH-20 the same after the first import by Import again", async () => {
    reply = [200, { import: { status: "imported" } }];
    card({ importedAt: null });
    expect(screen.getByText("Saved. Nothing imported yet.")).toBeTruthy();
    fireEvent.click(button("Import again"));
    await screen.findByText("Profile imported.");
    expect(screen.queryByText("Saved. Nothing imported yet.")).toBeNull();
  });

  it("DGN-03 Remove does not open its dialog while a save is running", async () => {
    reply = [200, { saved: true, import: { status: "imported" } }];
    card();
    save("other");
    fireEvent.click(button("Remove username"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await screen.findByText(/Profile imported\./);
    fireEvent.click(button("Remove username"));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("DGN-11 a failed Import again says that the last import is kept; a 401 says sign in", async () => {
    reply = [200, { import: { status: "unavailable" } }];
    card();
    fireEvent.click(button("Import again"));
    await screen.findByText(
      "Couldn't read the profile now. Try again later. Your last import is kept.",
    );
    reply = [401, { error: "NOT_AUTHENTICATED" }];
    fireEvent.click(button("Import again"));
    await screen.findByText("Your session ended. Sign in again.");
  });

  it("DGN-12 with the import off: no Import again, a note, and Save still works", async () => {
    reply = [200, { saved: true, import: { status: "turned_off" } }];
    card({ ...empty, importEnabled: false });
    expect(screen.getByText(/Importing is turned off for now\. You can still/)).toBeTruthy();
    save("someone");
    await screen.findByText("Username saved. Importing is turned off for now.");
    expect(screen.queryByRole("button", { name: "Import again" })).toBeNull();
    expect(button("Remove username")).toBeTruthy();
  });

  it("DGN-03 Remove asks first, says what is deleted, and Cancel gives the focus back", async () => {
    card();
    fireEvent.click(button("Remove username"));
    const dialog = await screen.findByRole("dialog", { name: "Remove your LeetCode username?" });
    expect(dialog.textContent).toContain("weekly summary. Your study time stays.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(button("Remove username")));
    expect(calls).toEqual([]);
  });

  it("DGN-03 confirming removes, and the focus goes to the empty field", async () => {
    reply = [200, { removed: true }];
    card();
    fireEvent.click(button("Remove username"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove username" }));
    await screen.findByText("Username removed.");
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(field().value).toBe("");
    expect(calls[0]?.line).toBe("DELETE /api/settings/leetcode");
  });
});

describe("Weekly summary switch", () => {
  const toggle = () => screen.getByRole("switch", { name: "Weekly summary" });

  it("DGN-36 turning it off calls DELETE and shows it off", async () => {
    reply = [200, { accepted: false }];
    render(<WeeklySummarySwitch on aiEnabled />);
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle());
    await screen.findByText("Weekly summary is off.");
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(calls).toEqual([{ line: "DELETE /api/ai/notice", body: { feature: "weekly_summary" } }]);
  });

  it("DGN-36 turning it on sends nothing, stays off and points to Diagnosis", () => {
    render(<WeeklySummarySwitch on={false} aiEnabled />);
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("status").textContent).toContain("open Diagnosis and choose Continue");
    expect(screen.getByRole("link", { name: "Open Diagnosis" }).getAttribute("href")).toBe(
      "/diagnosis",
    );
    expect(calls).toEqual([]);
  });

  it("DGN-36 DGN-40 with AI off it says so and promises no notice", () => {
    render(<WeeklySummarySwitch on={false} aiEnabled={false} />);
    expect(screen.getByText("AI summaries are turned off for now.")).toBeTruthy();
    fireEvent.click(toggle());
    expect(screen.queryByText(/choose Continue/)).toBeNull();
  });

  it("DGN-36 a failed turn off leaves it on and says why", async () => {
    reply = [500, { error: "INTERNAL" }];
    render(<WeeklySummarySwitch on aiEnabled />);
    fireEvent.click(toggle());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't turn the weekly summary off. Try again in a moment.",
    );
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });
});
