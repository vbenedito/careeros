import { isValidElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  setting: "off" as "on" | "off" | "unknown",
  settingReads: 0,
  listReads: 0,
  periodSeconds: 600,
  problemRows: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "UTC" }) }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({}),
  getCurrentUser: async () => ({ id: "u1", email: "a@example.test" }),
}));
vi.mock("@/lib/dashboard/data", () => ({
  loadDashboard: async () => ({
    ok: true,
    data: {
      periodSeconds: state.periodSeconds,
      todaySeconds: 0,
      daily: [],
      domains: [{ domain: "leetcode.com", seconds: 600 }],
      todayDomains: [],
      calendar: [{ day: "2026-12-01", seconds: 600 }],
    },
  }),
}));
vi.mock("@/lib/problems/data", () => ({
  loadProblemSetting: async () => {
    state.settingReads += 1;
    return state.setting;
  },
  loadProblems: async () => {
    state.listReads += 1;
    return { ok: true, rows: state.problemRows };
  },
}));

import { ActivityChart } from "@/components/dashboard/activity-chart";
import { EmptyState } from "@/components/dashboard/empty-state";
import { ProblemsAnnouncement } from "@/components/dashboard/problems-announcement";
import { ProblemsCard } from "@/components/dashboard/problems-card";
import { SiteTime } from "@/components/dashboard/site-time";
import { TodayStripLive } from "@/components/dashboard/today-strip-live";
import { Heatmap } from "@/components/ui/heatmap";
import DashboardPage from "./page";

/** True when the element tree (children and element-valued props) contains `type`. */
function contains(node: unknown, type: unknown): boolean {
  if (Array.isArray(node)) return node.some((child) => contains(child, type));
  if (!isValidElement(node)) return false;
  if (node.type === type) return true;
  return Object.values(node.props as Record<string, unknown>).some((v) => contains(v, type));
}

/** The first element of `type` in the tree, so its props can be checked. */
function find(node: unknown, type: unknown): { props: Record<string, unknown> } | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, type);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  if (node.type === type) return node as unknown as { props: Record<string, unknown> };
  for (const v of Object.values(node.props as Record<string, unknown>)) {
    const hit = find(v, type);
    if (hit) return hit;
  }
  return null;
}

const render = async () => DashboardPage({ searchParams: Promise.resolve({}) });

beforeEach(() => {
  state.periodSeconds = 600;
  state.problemRows = [];
  state.setting = "off";
  state.settingReads = 0;
  state.listReads = 0;
});
afterEach(() => vi.unstubAllEnvs());
beforeEach(() => vi.stubEnv("NEXT_PUBLIC_EXTENSION_ID", "a".repeat(32)));

describe("dashboard page release flag (PRB-23, DASH-17, DASH-18)", () => {
  it("PRB-23 store version 0.2.3: no announcement, no problems card, no problem reads (setting off)", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.2.3");
    const page = await render();
    expect(contains(page, ProblemsAnnouncement)).toBe(false);
    expect(contains(page, ProblemsCard)).toBe(false);
    expect(state.settingReads + state.listReads).toBe(0);
  });

  it("PRB-23 store version 0.2.3: no card either when the stored setting is on", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.2.3");
    state.setting = "on";
    const page = await render();
    expect(contains(page, ProblemsCard)).toBe(false);
    expect(contains(page, ProblemsAnnouncement)).toBe(false);
    expect(state.settingReads + state.listReads).toBe(0);
  });

  it("PRB-23 a missing store version behaves like 0.2.3", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", undefined);
    const page = await render();
    expect(contains(page, ProblemsAnnouncement)).toBe(false);
    expect(contains(page, ProblemsCard)).toBe(false);
  });

  it("PRB-23 store version 0.3.0, setting off: the announcement shows, the card does not (DASH-18)", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.0");
    const page = await render();
    expect(contains(page, ProblemsAnnouncement)).toBe(true);
    expect(contains(page, ProblemsCard)).toBe(false);
  });

  it("PRB-23 store version 0.3.0, setting on: the card shows, the announcement does not (DASH-17)", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.0");
    state.setting = "on";
    const page = await render();
    expect(contains(page, ProblemsCard)).toBe(true);
    expect(contains(page, ProblemsAnnouncement)).toBe(false);
  });

  it("ENV-05c PRB-22 store version 0.3.0: LeetCode-only copy for the card and the announcement", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.0");
    state.setting = "on";
    expect(find(await render(), ProblemsCard)?.props.neetCode).toBe(false);
    state.setting = "off";
    expect(find(await render(), ProblemsAnnouncement)?.props.neetCode).toBe(false);
  });

  it("ENV-05c PRB-22 store version 0.3.1 turns the NeetCode copy on, for the card and the announcement", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.1");
    state.setting = "on";
    expect(find(await render(), ProblemsCard)?.props.neetCode).toBe(true);
    state.setting = "off";
    expect(find(await render(), ProblemsAnnouncement)?.props.neetCode).toBe(true);
  });
});

/** The depth-first order in which the given component types first appear in the tree. */
function order(node: unknown, types: unknown[]): unknown[] {
  const seen: unknown[] = [];
  const walk = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isValidElement(n)) return;
    if (types.includes(n.type) && !seen.includes(n.type)) seen.push(n.type);
    for (const v of Object.values(n.props as Record<string, unknown>)) walk(v);
  };
  walk(node);
  return seen;
}

describe("dashboard page layout (RDS-21..25)", () => {
  it("RDS-25 RDS-22 RDS-23 RDS-24 order: announcement, Today strip, focus chart, time by site, problems, calendar", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.0");
    state.setting = "on";
    const page = await render();
    expect(order(page, [TodayStripLive, ActivityChart, SiteTime, ProblemsCard, Heatmap])).toEqual([
      TodayStripLive,
      ActivityChart,
      SiteTime,
      ProblemsCard,
      Heatmap,
    ]);
    state.setting = "off";
    const withAnnouncement = await render();
    expect(order(withAnnouncement, [ProblemsAnnouncement, TodayStripLive, ActivityChart])).toEqual([
      ProblemsAnnouncement,
      TodayStripLive,
      ActivityChart,
    ]);
  });

  it("RDS-21 problems studied is the number of DASH-17 rows, and absent while tracking is off", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.0");
    state.setting = "on";
    state.problemRows = [{}, {}, {}];
    expect(find(await render(), TodayStripLive)?.props.problemsStudied).toBe(3);
    state.setting = "off";
    expect(find(await render(), TodayStripLive)?.props.problemsStudied).toBeNull();
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.2.3");
    state.setting = "on";
    expect(find(await render(), TodayStripLive)?.props.problemsStudied).toBeNull();
  });

  it("RDS-24 the study calendar gets today's date and the 84-day totals", async () => {
    const heat = find(await render(), Heatmap);
    expect(heat?.props.totals).toEqual([{ day: "2026-12-01", seconds: 600 }]);
    expect(typeof heat?.props.today).toBe("string");
  });

  it("DASH-11 a period without study time shows the empty state instead of the charts; the strip stays", async () => {
    state.periodSeconds = 0;
    const page = await render();
    expect(contains(page, EmptyState)).toBe(true);
    expect(contains(page, ActivityChart)).toBe(false);
    expect(contains(page, TodayStripLive)).toBe(true);
  });
});
