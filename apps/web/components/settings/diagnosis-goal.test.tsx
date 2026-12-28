// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiagnosisGoal } from "./diagnosis-goal";

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: nav.refresh }) }));

let sent: unknown[] = [];
let status = 200;
beforeEach(() => {
  sent = [];
  status = 200;
  nav.refresh.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push([init.method, url, JSON.parse(String(init.body))]);
      return new Response(JSON.stringify({ goal: 50 }), { status });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const field = () => screen.getByLabelText("Solved problems per core topic");
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

describe("diagnosis goal card", () => {
  it("DGN-49 DASH-20 the targets follow the number as it is typed", () => {
    render(<DiagnosisGoal goal={30} />);
    expect(screen.getByText(/^Targets: 30 per core topic, 15 per important/)).toBeTruthy();
    type("50");
    expect(screen.getByText(/^Targets: 50 per core topic, 25 per important/)).toBeTruthy();
    expect(screen.getByText(/stays as it is until the next one/)).toBeTruthy();
  });

  it("DGN-49 saves with PUT, says so and refreshes", async () => {
    render(<DiagnosisGoal goal={30} />);
    type("50");
    save();
    await screen.findByText("Goal saved.");
    expect(sent).toEqual([["PUT", "/api/settings/diagnosis-goal", { goal: 50 }]]);
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("DGN-49 a number out of range is not sent", () => {
    render(<DiagnosisGoal goal={30} />);
    type("5");
    save();
    expect(screen.getByRole("alert").textContent).toBe("Enter a whole number from 10 to 100.");
    expect(document.activeElement).toBe(field());
    expect(sent).toEqual([]);
  });

  it("DGN-49 a failed save says what to do", async () => {
    status = 500;
    render(<DiagnosisGoal goal={30} />);
    save();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't save this setting. Try again in a moment.",
    );
  });
});
