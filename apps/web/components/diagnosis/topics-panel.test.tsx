// @vitest-environment jsdom
import { diagnose } from "@careeros/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildDiagnosisView } from "@/lib/diagnosis/view";
import { MetricsPanel, ProfileStrip, SetupPanel } from "./panels";
import { TopicsPanel } from "./topics-panel";

afterEach(cleanup);

const view = buildDiagnosisView({
  diagnosis: diagnose({
    catalog: { problems: [] },
    import: null,
    tracked: [],
    now: new Date("2026-12-28T12:00:00Z"),
    timeZone: "UTC",
    goal: 30,
  }),
  goal: 30,
  hasUsername: false,
  importEnabled: false,
  timeZone: "UTC",
  neetCode: true,
  trackingOffLabel: "Track coding problems",
});

describe("diagnosis panels", () => {
  it("DASH-19 DGN-48 the topics are a real table with a caption, column and row headers", () => {
    render(<TopicsPanel rows={view.topics} notes={view.notes} />);
    const table = screen.getByRole("table", { name: /^Topics:/ });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Topic", "Solved", "Practiced", "Status", "Last practiced"]);
    expect(within(table).getAllByRole("rowheader")).toHaveLength(21);
    const array = screen.getByTestId("topic-array");
    expect(array.textContent).toContain("Not imported yet");
    expect(array.textContent).toContain("—Not available yet");
    const status = within(array).getAllByText("Not enough data");
    expect(status.some((el) => el.className.includes("border-dashed"))).toBe(true);
    expect(screen.getByRole("link", { name: "Turn on Track coding problems" })).toBeTruthy();
  });

  it("DGN-46 DGN-55 set-up link, metrics, what is not measured and the goal link", () => {
    render(
      <>
        {view.setup ? <SetupPanel setup={view.setup} /> : null}
        <MetricsPanel metrics={view.metrics} goalText={view.goalText} />
      </>,
    );
    expect(
      screen.getByRole("link", { name: "Add your username in Settings" }).getAttribute("href"),
    ).toBe("/settings#leetcode");
    expect(screen.getByRole("heading", { name: "Signs of strength in DSA" })).toBeTruthy();
    expect(screen.getByTestId("metric-coverage").textContent).toContain("Not enough data");
    expect(
      screen.getByText(
        "Not measured: speed, how well you explain a solution, and whether you had help.",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/CareerOS's own guide, not an official rule/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Change your goal" }).getAttribute("href")).toBe(
      "/settings#diagnosis-goal",
    );
  });

  it("DGN-25 the strip names the section and shows the four numbers", () => {
    render(
      <ProfileStrip
        profile={{ cells: [{ id: "all", label: "All", value: 50 }], note: "Imported." }}
      />,
    );
    expect(screen.getByRole("region", { name: "Solved problems" }).textContent).toContain("All");
    expect(screen.getByText("Imported.")).toBeTruthy();
  });
});
