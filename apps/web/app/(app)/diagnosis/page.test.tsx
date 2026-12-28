import { diagnose } from "@careeros/shared";
import { isValidElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  loads: [] as string[],
  result: null as unknown,
  tz: "UTC" as string | undefined,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (state.tz ? { value: state.tz } : undefined) }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/problems/data", () => ({ loadProblemSetting: async () => "off" }));
vi.mock("@/lib/diagnosis/load", () => ({
  loadDiagnosis: async (_: unknown, timeZone: string) => {
    state.loads.push(timeZone);
    return timeZone === "america/sao_paulo"
      ? { ok: false, reason: "invalid-time-zone" }
      : state.result;
  },
}));

import { LoadError } from "@/components/dashboard/load-error";
import { TimeZoneGate } from "@/components/dashboard/time-zone-sync";
import { SetupPanel } from "@/components/diagnosis/panels";
import { TopicsPanel } from "@/components/diagnosis/topics-panel";
import { WeeklySummary } from "@/components/diagnosis/weekly-summary";
import DiagnosisPage from "./page";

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

const diagnosis = diagnose({
  catalog: { problems: [] },
  import: null,
  tracked: [],
  now: new Date("2026-12-28T12:00:00Z"),
  timeZone: "UTC",
  goal: 30,
});

beforeEach(() => {
  state.loads = [];
  state.tz = "UTC";
  state.result = { ok: true, diagnosis, goal: 30, hasUsername: false };
  vi.stubEnv("DIAGNOSIS_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("diagnosis page", () => {
  it("DGN-56 off: notFound, and nothing is read", async () => {
    for (const value of [undefined, "", "1", "TRUE", "false"]) {
      vi.stubEnv("DIAGNOSIS_ENABLED", value);
      await expect(DiagnosisPage(), String(value)).rejects.toThrow("NOT_FOUND");
    }
    expect(state.loads).toEqual([]);
  });

  it("DASH-19 DGN-46 the set-up panel, the summary and the topics", async () => {
    const page = await DiagnosisPage();
    expect(find(page, SetupPanel)).not.toBeNull();
    expect(find(page, WeeklySummary)).not.toBeNull();
    expect(find(page, TopicsPanel)?.props.rows).toHaveLength(21);
    expect(find(page, TimeZoneGate)?.props.status).toBe("viewer");
  });

  it("DASH-07 DASH-19 a first visit is unresolved", async () => {
    state.tz = undefined;
    expect(find(await DiagnosisPage(), TimeZoneGate)?.props.status).toBe("unresolved");
  });

  it("DASH-07 DASH-19 a zone the database refuses is read again in UTC, with the hint", async () => {
    state.tz = "america/sao_paulo";
    const page = await DiagnosisPage();
    expect(state.loads).toEqual(["america/sao_paulo", "UTC"]);
    expect(find(page, TimeZoneGate)?.props.status).toBe("fallback");
  });

  it("DGN-46 a load error keeps its own text and a retry link", async () => {
    state.result = { ok: false, reason: "temporary" };
    const page = await DiagnosisPage();
    expect(find(page, LoadError)?.props).toMatchObject({
      kind: "temporary",
      retryHref: "/diagnosis",
      title: "Couldn't load your diagnosis",
    });
    expect(find(page, TopicsPanel)).toBeNull();
  });
});
