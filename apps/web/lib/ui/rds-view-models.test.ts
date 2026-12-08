import { describe, expect, it } from "vitest";
import { COUNT_UP_MS, countUpValue, easeOutCubic, formatCount, shouldCountUp } from "./count-up";
import { addDays, isValidDay, parseDay } from "./dates";
import { buildHeatmap, HEAT_CLASS, HEATMAP_DAYS, heatLevel, heatmapLabel } from "./heatmap";
import { buildLaneCalendar, dayLabel } from "./lane-calendar";
import { buildPanelState } from "./panel";
import { buildRailItems } from "./rail";
import { buildDurationStat, buildStat } from "./stat";
import { buildStatusWord } from "./status-word";
import { buildTodayStrip } from "./today-strip";

describe("RDS-05 side rail", () => {
  const items = [
    { href: "/admin", label: "Overview", exact: true },
    { href: "/admin/posts", label: "Posts" },
    { href: "/settings", label: "Settings" },
  ];

  it("RDS-05 marks one active item with aria-current, not colour alone", () => {
    const rail = buildRailItems(items, "/admin/posts/2026-12-01");
    expect(rail.map((i) => i.active)).toEqual([false, true, false]);
    expect(rail[1]?.ariaCurrent).toBe("page");
    expect(rail[0]?.ariaCurrent).toBeUndefined();
  });

  it("RDS-05 an exact item is not active on a child path, and a query is ignored", () => {
    expect(buildRailItems(items, "/admin?tab=x")[0]?.active).toBe(true);
    expect(buildRailItems(items, "/admin/cost").some((i) => i.active)).toBe(false);
  });
});

describe("RDS-05 big-number stat", () => {
  it("RDS-05 keeps label, value and an optional sub-line", () => {
    expect(buildStat({ label: "Problems", value: 7.9, subline: " this week " })).toEqual({
      label: "Problems",
      value: "7",
      subline: "this week",
      count: { kind: "integer", target: 7 },
    });
    expect(buildStat({ label: "Today", value: "1h 12m" }).subline).toBeNull();
  });

  it("RDS-05 formats durations with the shared format", () => {
    expect(buildDurationStat("Today", 4320).value).toBe("1h 12m");
    expect(buildDurationStat("Today", 0).value).toBe("0m");
  });
});

describe("RDS-05 Today strip", () => {
  const base = {
    todaySeconds: 3600,
    periodLabel: "Last 7 days",
    periodSeconds: 7200,
    problemsStudied: 3,
    extension: "Connected" as const,
  };

  it("RDS-21 has Today, period, problems and extension, in that order", () => {
    const cells = buildTodayStrip(base);
    expect(cells.map((c) => c.id)).toEqual(["today", "period", "problems", "extension"]);
    expect(cells.map((c) => c.value)).toEqual(["1h 00m", "2h 00m", "3", "Connected"]);
    expect(cells[1]?.label).toBe("Last 7 days");
  });

  it("RDS-21 hides problems while problem tracking is off", () => {
    const cells = buildTodayStrip({ ...base, problemsStudied: null });
    expect(cells.map((c) => c.id)).toEqual(["today", "period", "extension"]);
  });

  it("RDS-21 shows zero problems when tracking is on", () => {
    expect(buildTodayStrip({ ...base, problemsStudied: 0 })[2]?.value).toBe("0");
  });
});

describe("RDS-05 status word", () => {
  it("RDS-05 always has an icon and a word", () => {
    for (const tone of ["success", "warning", "danger", "pending", "neutral"] as const) {
      const view = buildStatusWord(tone);
      expect(view.icon).toBeTruthy();
      expect(view.word.length).toBeGreaterThan(0);
    }
  });

  it("RDS-05 uses the given word, and the tone's default for an empty one", () => {
    expect(buildStatusWord("danger", "Failed, HTTP 502").word).toBe("Failed, HTTP 502");
    expect(buildStatusWord("danger", "  ").word).toBe("Failed");
  });

  it("RDS-05 tones map to different icons", () => {
    const icons = (["success", "warning", "danger", "pending", "neutral"] as const).map(
      (t) => buildStatusWord(t).icon,
    );
    expect(new Set(icons).size).toBe(5);
  });
});

describe("RDS-05 lane calendar", () => {
  const lanes = [
    { id: "ig", label: "Instagram" },
    { id: "yt", label: "YouTube" },
  ];

  it("RDS-05 has one row per lane and one column per day", () => {
    const view = buildLaneCalendar("2026-12-07", 7, lanes, []);
    expect(view.days).toHaveLength(7);
    expect(view.lanes.map((l) => l.cells.length)).toEqual([7, 7]);
    expect(view.days[0]?.label).toBe("Mon 7 Dec");
  });

  it("RDS-05 puts an entry in its lane and day with a text status", () => {
    const view = buildLaneCalendar("2026-12-07", 7, lanes, [
      { laneId: "yt", day: "2026-12-09", time: "17:00", tone: "pending", word: "Scheduled" },
    ]);
    const cell = view.lanes[1]?.cells[2];
    expect(cell?.entry?.status.word).toBe("Scheduled");
    expect(cell?.label).toBe("YouTube, Wed 9 Dec: 17:00 Scheduled");
    expect(view.lanes[0]?.cells[2]?.entry).toBeNull();
  });

  it("RDS-31 a day with no record on any lane says so in words", () => {
    const view = buildLaneCalendar("2026-12-11", 2, lanes, [
      { laneId: "ig", day: "2026-12-11", tone: "pending", word: "Scheduled" },
    ]);
    expect(view.emptyDayNotes).toEqual(["Sat 12 Dec has no video yet on any network."]);
    expect(dayLabel("2026-12-12")).toBe("Sat 12 Dec");
  });
});

describe("RDS-05 heatmap", () => {
  it("RDS-24 covers 84 days, weeks start on Monday, today is last", () => {
    // 2026-12-08 is a Tuesday.
    const view = buildHeatmap("2026-12-08", []);
    const cells = view.weeks.flat().filter((c) => c !== null);
    expect(cells).toHaveLength(HEATMAP_DAYS);
    expect(cells.at(-1)?.day).toBe("2026-12-08");
    expect(cells[0]?.day).toBe("2026-09-16");
    // Every week is 7 rows (Mon..Sun); 2026-09-16 is a Wednesday, so two empty slots lead.
    expect(view.weeks.every((w) => w.length === 7)).toBe(true);
    expect(view.weeks[0]?.slice(0, 2)).toEqual([null, null]);
    expect(view.weeks[0]?.[2]?.day).toBe("2026-09-16");
    expect(view.weeks.at(-1)?.[1]?.day).toBe("2026-12-08");
    expect(view.weeks.at(-1)?.[2]).toBeNull();
  });

  it("RDS-05 each square has the accessible name 'Tue, Dec 1: 1h 12m'", () => {
    expect(heatmapLabel("2026-12-01", 4320)).toBe("Tue, Dec 1: 1h 12m");
    expect(heatmapLabel("2026-12-02", 0)).toBe("Wed, Dec 2: no study time");
    expect(heatmapLabel("2026-12-03", 30)).toBe("Thu, Dec 3: <1m");
    const view = buildHeatmap("2026-12-08", [{ day: "2026-12-01", seconds: 4320 }]);
    const labels = view.weeks.flat().map((c) => c?.label);
    expect(labels).toContain("Tue, Dec 1: 1h 12m");
  });

  it("RDS-24 uses five steps, with no time as the empty step", () => {
    expect(heatLevel(0, 100)).toBe(0);
    expect(heatLevel(1, 100)).toBe(1);
    expect(heatLevel(50, 100)).toBe(2);
    expect(heatLevel(75, 100)).toBe(3);
    expect(heatLevel(100, 100)).toBe(4);
    expect(heatLevel(10, 0)).toBe(0);
  });

  it("RDS-24 has the caption and the Less / More legend", () => {
    const view = buildHeatmap("2026-12-08", []);
    expect(view.caption).toBe("Each square is one day. Darker means more study time.");
    expect(view.legend).toEqual({ less: "Less", more: "More" });
  });

  it("RDS-07 gives a text equivalent of the numbers", () => {
    expect(buildHeatmap("2026-12-08", []).summary).toBe("No study time in the last 12 weeks.");
    const view = buildHeatmap("2026-12-08", [
      { day: "2026-12-01", seconds: 3600 },
      { day: "2026-12-02", seconds: 1800 },
    ]);
    expect(view.summary).toBe("2 of the last 84 days have study time, 1h 30m in total.");
    expect(view.details.map((d) => d.day)).toEqual(["2026-12-01", "2026-12-02"]);
  });
});

describe("RDS-05 panel", () => {
  it("RDS-05 shows the body when there is data", () => {
    expect(buildPanelState({ hasData: true, emptyMessage: "Nothing yet." })).toEqual({
      kind: "ready",
    });
  });

  it("RDS-05 shows the empty message when there is no data", () => {
    expect(buildPanelState({ hasData: false, emptyMessage: "Nothing yet." })).toEqual({
      kind: "empty",
      message: "Nothing yet.",
    });
  });

  it("RDS-05 an error shows the HTTP status only, and wins over empty", () => {
    expect(buildPanelState({ errorStatus: 502, hasData: false, emptyMessage: "x" })).toEqual({
      kind: "error",
      message: "Couldn't load this panel (HTTP 502).",
    });
    expect(buildPanelState({ errorStatus: Number.NaN, hasData: true, emptyMessage: "x" })).toEqual({
      kind: "error",
      message: "Couldn't load this panel.",
    });
  });
});

describe("RDS-24 heatmap input is validated", () => {
  it("RDS-24 isValidDay accepts real YYYY-MM-DD dates only", () => {
    for (const ok of ["2026-12-08", "2028-02-29", "1000-01-01"]) expect(isValidDay(ok)).toBe(true);
    for (const bad of [
      "2026-02-30",
      "2026-13-01",
      "2026-1-5",
      "26-12-08",
      "",
      "0099-01-01",
      "2026-12-08T00:00",
    ])
      expect(isValidDay(bad)).toBe(false);
    expect(isValidDay(20261208)).toBe(false);
  });

  it("RDS-24 parseDay and addDays throw a RangeError for a bad day, never an Invalid Date", () => {
    expect(() => parseDay("2026-02-30")).toThrow(RangeError);
    expect(() => addDays("nope", 1)).toThrow(RangeError);
    expect(() => buildHeatmap("2026-02-30", [])).toThrow(RangeError);
    expect(() => buildLaneCalendar("not-a-day", 2, [], [])).toThrow(RangeError);
  });

  it("RDS-24 ignores NaN, infinite and badly dated entries instead of poisoning the scale", () => {
    const view = buildHeatmap("2026-12-08", [
      { day: "2026-12-01", seconds: 3600 },
      { day: "2026-12-02", seconds: Number.NaN },
      { day: "2026-12-03", seconds: Number.POSITIVE_INFINITY },
      { day: "2026-13-40", seconds: 9999 },
    ]);
    const cells = view.weeks.flat().filter((c) => c !== null);
    expect(cells.find((c) => c.day === "2026-12-01")?.level).toBe(4);
    expect(cells.find((c) => c.day === "2026-12-02")?.level).toBe(0);
    expect(cells.find((c) => c.day === "2026-12-03")?.level).toBe(0);
    expect(view.details.map((d) => d.day)).toEqual(["2026-12-01"]);
    expect(view.summary).toBe("1 of the last 84 days have study time, 1h 00m in total.");
  });

  it("RDS-24 adds up several entries for the same day", () => {
    const view = buildHeatmap("2026-12-08", [
      { day: "2026-12-01", seconds: 1800 },
      { day: "2026-12-01", seconds: 1800 },
    ]);
    const cell = view.weeks.flat().find((c) => c?.day === "2026-12-01");
    expect(cell?.seconds).toBe(3600);
    expect(cell?.label).toBe("Tue, Dec 1: 1h 00m");
  });

  it("RDS-24 every step has its own class, the empty one is outlined", () => {
    expect(new Set(Object.values(HEAT_CLASS)).size).toBe(5);
    expect(HEAT_CLASS[0]).toContain("ring-border");
  });
});

describe("RDS-04 count-up", () => {
  it("RDS-04 eases out from the old number and ends exactly on the new one", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(countUpValue(100, 400, 0)).toBe(100);
    expect(countUpValue(100, 400, COUNT_UP_MS)).toBe(400);
    expect(countUpValue(100, 400, COUNT_UP_MS * 5)).toBe(400);
    expect(countUpValue(400, 100, COUNT_UP_MS / 2)).toBeLessThan(400);
  });

  it("RDS-04 reuses the stat formatters on the underlying number", () => {
    expect(formatCount({ kind: "duration", target: 0 }, 4320)).toBe("1h 12m");
    expect(formatCount({ kind: "integer", target: 0 }, 7.9)).toBe("7");
    expect(buildDurationStat("Today", 4320).count).toEqual({ kind: "duration", target: 4320 });
    expect(buildStat({ label: "Extension", value: "Connected" }).count).toBeUndefined();
  });

  it("RDS-04 counts only when a shown number changes, and never under reduced motion", () => {
    const a = { kind: "duration", target: 60 } as const;
    const b = { kind: "duration", target: 600 } as const;
    expect(shouldCountUp(a, b, false)).toBe(true);
    expect(shouldCountUp(a, b, true)).toBe(false);
    expect(shouldCountUp(a, a, false)).toBe(false);
    expect(shouldCountUp(null, b, false)).toBe(false);
    expect(shouldCountUp(a, null, false)).toBe(false);
  });
});
