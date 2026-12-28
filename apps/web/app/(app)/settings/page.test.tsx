import { isValidElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  reads: 0,
  ruleReads: 0,
  diagnosisReads: 0,
  diagnosis: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("redirect");
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({
        data: { claims: { email: "a@example.test", app_metadata: { provider: "google" } } },
      }),
    },
    from: () => ({ select: () => ({ order: async () => ({ data: [], error: null }) }) }),
  }),
}));
vi.mock("@/lib/leetcode/settings-data", () => ({
  loadDiagnosisSettings: async () => {
    state.diagnosisReads += 1;
    return state.diagnosis;
  },
}));
vi.mock("@/lib/problems/data", () => ({
  loadProblemSetting: async () => {
    state.reads += 1;
    return "off";
  },
  hasStoredProblems: async () => {
    state.reads += 1;
    return false;
  },
  loadProblemSiteRules: async () => {
    state.ruleReads += 1;
    return [];
  },
}));

import { DiagnosisGoal } from "@/components/settings/diagnosis-goal";
import { LeetCodeUsername, WeeklySummarySwitch } from "@/components/settings/leetcode-username";
import { ProblemSites } from "@/components/settings/problem-sites";
import { ProblemsSetting } from "@/components/settings/problems-setting";
import SettingsPage from "./page";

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

const render = async () => SettingsPage({ searchParams: Promise.resolve({}) });

beforeEach(() => {
  state.reads = 0;
  state.ruleReads = 0;
  state.diagnosisReads = 0;
  state.diagnosis = {
    profile: { username: "someone", importedAt: null },
    nextImportAt: null,
    summary: "off",
    goal: 30,
  };
});
afterEach(() => vi.unstubAllEnvs());
beforeEach(() => vi.stubEnv("NEXT_PUBLIC_EXTENSION_ID", "a".repeat(32)));

describe("settings page release flag (PRB-23, DASH-16)", () => {
  it("PRB-23 store version 0.2.3, empty or missing: no problems section and no problem reads", async () => {
    for (const value of ["0.2.3", "", undefined]) {
      vi.stubEnv("EXTENSION_STORE_VERSION", value);
      const page = await render();
      expect(contains(page, ProblemsSetting)).toBe(false);
    }
    expect(state.reads).toBe(0);
  });

  it("PRB-23 store version 0.3.0: the section shows as before (DASH-16)", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.0");
    const page = await render();
    expect(contains(page, ProblemsSetting)).toBe(true);
    expect(state.reads).toBe(2);
  });

  it("ENV-05c PRB-22 store version 0.3.0: LeetCode-only copy and check (neetCode false)", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.0");
    expect(find(await render(), ProblemsSetting)?.props.neetCode).toBe(false);
  });

  it("ENV-05c PRB-22 store version 0.3.1: coding problems copy and the per-site check", async () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.1");
    const setting = find(await render(), ProblemsSetting);
    expect(setting?.props.neetCode).toBe(true);
    // No tracked sites in this test: a problem site is missing.
    expect(setting?.props.siteTracked).toBe(false);
  });

  it("ENV-05c PSR-21 DASH-16 problem sites show only from store version 0.4.0, with no reads before", async () => {
    for (const value of ["0.3.1", "", undefined]) {
      vi.stubEnv("EXTENSION_STORE_VERSION", value);
      expect(contains(await render(), ProblemSites)).toBe(false);
    }
    expect(state.ruleReads).toBe(0);
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.4.0");
    expect(contains(await render(), ProblemSites)).toBe(true);
    expect(state.ruleReads).toBe(1);
  });
});

/** The ids of the cards, in page order. */
function cardIds(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(cardIds);
  if (!isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  const own = typeof props["aria-labelledby"] === "string" ? [props["aria-labelledby"]] : [];
  return [...own, ...Object.values(props).flatMap(cardIds)];
}

describe("settings page Diagnosis cards (DASH-20, DGN-56)", () => {
  it("DGN-56 off: no cards and none of their reads; the page is as before", async () => {
    for (const value of [undefined, "", "false", "1"]) {
      vi.stubEnv("DIAGNOSIS_ENABLED", value);
      const page = await render();
      expect(contains(page, LeetCodeUsername)).toBe(false);
      expect(contains(page, DiagnosisGoal)).toBe(false);
      expect(contains(page, WeeklySummarySwitch)).toBe(false);
      expect(cardIds(page)).toEqual(["sites-title", "extension-title", "account-title"]);
    }
    expect(state.diagnosisReads).toBe(0);
  });

  it("DASH-20 DGN-47 on: the two cards after problem tracking, before Problem sites, at any extension version", async () => {
    vi.stubEnv("DIAGNOSIS_ENABLED", "true");
    vi.stubEnv("EXTENSION_STORE_VERSION", "");
    expect(cardIds(await render())).toEqual([
      "sites-title",
      "leetcode-title",
      "goal-title",
      "extension-title",
      "account-title",
    ]);
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.4.0");
    expect(cardIds(await render())).toEqual([
      "sites-title",
      "problems-title",
      "leetcode-title",
      "goal-title",
      "problem-sites-title",
      "extension-title",
      "account-title",
    ]);
  });

  it("DASH-20 a part that could not be read says so; the other cards stay", async () => {
    vi.stubEnv("DIAGNOSIS_ENABLED", "true");
    state.diagnosis = { profile: null, nextImportAt: null, summary: "unknown", goal: null };
    const page = await render();
    expect(contains(page, LeetCodeUsername)).toBe(false);
    expect(contains(page, DiagnosisGoal)).toBe(false);
    expect(cardIds(page)).toContain("account-title");
    expect(JSON.stringify(page)).toContain("Couldn't load your LeetCode settings.");
    expect(JSON.stringify(page)).toContain("Couldn't load your diagnosis goal.");
  });
});
