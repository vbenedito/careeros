// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { cleanup, render, screen, within } from "@testing-library/react";
import { Home, Settings } from "lucide-react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDurationStat } from "@/lib/ui/stat";
import { BigStat } from "./big-stat";
import { Heatmap } from "./heatmap";
import { LaneCalendar } from "./lane-calendar";
import { Panel } from "./panel";
import { SideRail } from "./side-rail";
import { StatusWord } from "./status-word";
import { TodayStrip } from "./today-strip";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe("RDS-05 components", () => {
  it("RDS-05 side rail: icon and label, active item has aria-current", () => {
    render(
      <SideRail
        label="Main navigation"
        pathname="/settings"
        items={[
          { href: "/dashboard", label: "Dashboard", icon: <Home /> },
          { href: "/settings", label: "Settings", icon: <Settings /> },
        ]}
      />,
    );
    const nav = screen.getByRole("navigation", { hidden: true, name: "Main navigation" });
    const links = within(nav).getAllByRole("link", { hidden: true });
    expect(links.map((l) => l.textContent)).toEqual(["Dashboard", "Settings"]);
    expect(links[1]?.getAttribute("aria-current")).toBe("page");
    expect(links[0]?.getAttribute("aria-current")).toBeNull();
  });

  it("RDS-05 big-number stat renders label, value and sub-line", () => {
    render(
      <dl>
        <BigStat stat={{ label: "Today", value: "1h 12m", subline: "since 08:00" }} />
      </dl>,
    );
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("1h 12m").className).toContain("tabular-nums");
    expect(screen.getByText("since 08:00")).toBeTruthy();
  });

  it("RDS-04 big-number stat counts up when its number changes and keeps the final value for screen readers", () => {
    vi.useFakeTimers();
    stubReducedMotion(false);
    const stat = (seconds: number) => buildDurationStat("Today", seconds);
    const { rerender, container } = render(<BigStat stat={stat(600)} valueTestId="v" />);
    expect(screen.getByTestId("v").textContent).toBe("10m");
    expect(container.querySelector("[aria-hidden='true']")).toBeNull();
    rerender(<BigStat stat={stat(4320)} valueTestId="v" />);
    // Before any frame runs, the old value is still shown: the new one never flashes first.
    expect(screen.getByTestId("v").querySelector("[aria-hidden='true']")?.textContent).toBe("10m");
    act(() => {
      vi.advanceTimersByTime(100);
    });
    const dd = screen.getByTestId("v");
    expect(dd.querySelector(".sr-only")?.textContent).toBe("1h 12m");
    expect(dd.querySelector("[aria-hidden='true']")).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("v").textContent).toBe("1h 12m");
    expect(container.querySelector("[aria-hidden='true']")).toBeNull();
  });

  it("RDS-04 big-number stat shows the final value at once under reduced motion", () => {
    stubReducedMotion(true);
    const { rerender, container } = render(
      <BigStat stat={buildDurationStat("Today", 600)} valueTestId="v" />,
    );
    rerender(<BigStat stat={buildDurationStat("Today", 4320)} valueTestId="v" />);
    expect(screen.getByTestId("v").textContent).toBe("1h 12m");
    expect(container.querySelector("[aria-hidden='true']")).toBeNull();
  });

  it("RDS-21 Today strip shows the problems cell only when tracking is on", () => {
    const props = {
      todaySeconds: 600,
      periodLabel: "Last 7 days",
      periodSeconds: 1200,
      extension: "Not installed" as const,
    };
    const { rerender } = render(<TodayStrip {...props} problemsStudied={null} />);
    expect(screen.queryByText("Problems studied")).toBeNull();
    expect(screen.getByText("Not installed")).toBeTruthy();
    rerender(<TodayStrip {...props} problemsStudied={4} />);
    expect(screen.getByText("Problems studied")).toBeTruthy();
  });

  it("RDS-05 status word shows an icon and a word", () => {
    const { container } = render(<StatusWord tone="danger" word="Failed, HTTP 502" />);
    expect(screen.getByText("Failed, HTTP 502")).toBeTruthy();
    expect(container.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("RDS-05 lane calendar: a row per lane, a column per day, empty days in words", () => {
    render(
      <LaneCalendar
        label="Next 7 days"
        startDay="2026-12-11"
        dayCount={2}
        lanes={[
          { id: "ig", label: "Instagram" },
          { id: "yt", label: "YouTube" },
        ]}
        entries={[{ laneId: "ig", day: "2026-12-11", tone: "pending", word: "Scheduled" }]}
      />,
    );
    const table = screen.getByRole("table", { name: "Next 7 days" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("Sat 12 Dec has no video yet on any network.")).toBeTruthy();
  });

  it("RDS-24 heatmap: a named square per day, caption, legend, details", () => {
    render(<Heatmap today="2026-12-08" totals={[{ day: "2026-12-01", seconds: 4320 }]} />);
    expect(screen.getByRole("img", { name: "Tue, Dec 1: 1h 12m" })).toBeTruthy();
    expect(screen.getAllByRole("img")).toHaveLength(84);
    expect(screen.getByText("Each square is one day. Darker means more study time.")).toBeTruthy();
    expect(screen.getByText("Less")).toBeTruthy();
    expect(screen.getByText("More")).toBeTruthy();
    expect(screen.getByText("Details")).toBeTruthy();
  });

  it("RDS-24 heatmap: every square has a name and a hover title, none is a tab stop; Details has the data", () => {
    render(<Heatmap today="2026-12-08" totals={[{ day: "2026-12-01", seconds: 4320 }]} />);
    for (const square of screen.getAllByRole("img")) {
      expect(square.getAttribute("tabindex")).toBeNull();
      expect(square.getAttribute("title")).toBe(square.getAttribute("aria-label"));
      expect(square.getAttribute("aria-label")).toMatch(/^\w{3}, \w{3} \d{1,2}: /);
    }
    expect(screen.getByText("Details")).toBeTruthy();
  });

  it("RDS-05 panel: headingLevel keeps the outline (h2 by default, h3 inside a panel)", () => {
    const { rerender } = render(<Panel title="Problems">body</Panel>);
    expect(screen.getByRole("heading", { level: 2, name: "Problems" })).toBeTruthy();
    rerender(
      <Panel title="Problems" headingLevel={3}>
        body
      </Panel>,
    );
    expect(screen.getByRole("heading", { level: 3, name: "Problems" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("RDS-05 panel passes layout props through (testid)", () => {
    render(
      <Panel title="Problems" data-testid="p">
        body
      </Panel>,
    );
    expect(screen.getByTestId("p").tagName).toBe("SECTION");
  });

  it("RDS-05 panel: body, empty state and error state with the HTTP status only", () => {
    const { rerender } = render(<Panel title="Time by site">body</Panel>);
    expect(screen.getByRole("heading", { name: "Time by site" })).toBeTruthy();
    expect(screen.getByText("body")).toBeTruthy();
    rerender(
      <Panel title="Time by site" hasData={false} emptyMessage="No time yet.">
        body
      </Panel>,
    );
    expect(screen.getByText("No time yet.")).toBeTruthy();
    expect(screen.queryByText("body")).toBeNull();
    rerender(
      <Panel title="Time by site" errorStatus={503}>
        body
      </Panel>,
    );
    expect(screen.getByRole("alert").textContent).toBe("Couldn't load this panel (HTTP 503).");
  });
});

describe("RDS-01 tokens only, RDS-06 tap targets", () => {
  const dir = `${import.meta.dirname}/`;
  const files = [
    "side-rail",
    "big-stat",
    "today-strip",
    "status-word",
    "lane-calendar",
    "heatmap",
    "panel",
  ].map((name) => readFileSync(`${dir}${name}.tsx`, "utf8"));

  it("RDS-01 the new components use no raw colours", () => {
    for (const source of files) {
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(source).not.toMatch(/\b(oklch|rgb|hsl)a?\(/);
      expect(source).not.toMatch(
        /\b(?:bg|text|border|fill|stroke)-(?:white|black|gray|slate|zinc|neutral|red|green|blue|amber|yellow)\b/,
      );
    }
  });

  it("RDS-03 the new components use flat shapes: no shadows, blur or gradients", () => {
    for (const source of files) {
      expect(source).not.toMatch(/\b(?:shadow-|blur-|bg-gradient)/);
    }
  });

  it("RDS-06 links and the Details control are at least 44 px (min-h-11)", () => {
    const rail = readFileSync(`${dir}side-rail.tsx`, "utf8");
    expect(rail).toContain("min-h-11");
    expect(readFileSync(`${dir}heatmap.tsx`, "utf8")).toContain("min-h-11");
  });

  it("RDS-06 the wide parts scroll inside their own box", () => {
    expect(readFileSync(`${dir}lane-calendar.tsx`, "utf8")).toContain("overflow-x-auto");
    expect(readFileSync(`${dir}heatmap.tsx`, "utf8")).toContain("overflow-x-auto");
  });
});
