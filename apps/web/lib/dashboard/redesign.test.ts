import { describe, expect, it } from "vitest";
import { buildTodayStrip } from "../ui/today-strip";
import { extensionStripView } from "./extension-strip";
import { todaySplit } from "./today-split";

describe("RDS-22 today's split by site", () => {
  it("RDS-22 names the top 3 sites, then Other", () => {
    expect(
      todaySplit([
        { domain: "leetcode.com", seconds: 2880 },
        { domain: "neetcode.io", seconds: 960 },
        { domain: "youtube.com", seconds: 480 },
        { domain: "docs.python.org", seconds: 300 },
        { domain: "example.org", seconds: 120 },
      ]),
    ).toBe("LeetCode 48m, NeetCode 16m, YouTube 8m, Other 7m");
  });

  it("RDS-22 sorts by time, shows a site that has no friendly name as its domain, and has no Other with 3 sites", () => {
    expect(
      todaySplit([
        { domain: "docs.python.org", seconds: 600 },
        { domain: "leetcode.com", seconds: 1200 },
      ]),
    ).toBe("LeetCode 20m, docs.python.org 10m");
  });

  it("RDS-22 no time today draws no line", () => {
    expect(todaySplit([])).toBeNull();
    expect(todaySplit([{ domain: "leetcode.com", seconds: 0 }])).toBeNull();
  });
});

describe("RDS-21 extension cell of the Today strip", () => {
  it("RDS-21 uses the DASH-13 words", () => {
    expect(extensionStripView("connected", "a@example.test")).toEqual({
      status: "Connected",
      note: "as a@example.test",
      canConnect: false,
    });
    expect(extensionStripView("not-installed").status).toBe("Not installed");
    expect(extensionStripView("not-connected").status).toBe("Not connected");
    expect(extensionStripView("not-installed").canConnect).toBe(true);
  });

  it("RDS-21 DASH-11 a phone is told where tracking runs and is not offered Connect", () => {
    const view = extensionStripView("unsupported-device");
    expect(view.canConnect).toBe(false);
    expect(view.note).toBe("Tracking runs in Chrome on a computer");
  });

  it("RDS-21 another account, an old extension and checking are not 'Connected'", () => {
    for (const kind of ["other-account", "outdated", "unknown-reply"] as const) {
      expect(extensionStripView(kind).status).toBe("Not connected");
    }
    expect(extensionStripView("checking").status).toBe("Checking…");
  });
});

describe("DASH-06 RDS-21 Today strip numbers", () => {
  it("DASH-06 today stays today and the period cell carries the period's label", () => {
    const cells = buildTodayStrip({
      todaySeconds: 600,
      periodLabel: "Oct 2026",
      periodSeconds: 2400,
      problemsStudied: null,
      extension: "Connected",
    });
    expect(cells.map((c) => [c.id, c.label, c.value])).toEqual([
      ["today", "Today", "10m"],
      ["period", "Oct 2026", "40m"],
      ["extension", "Extension", "Connected"],
    ]);
  });
});
