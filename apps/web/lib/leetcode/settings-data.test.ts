import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadDiagnosisSettings } from "./settings-data";

vi.mock("server-only", () => ({}));

type Reply = { data: unknown; error: { code: string } | null; status: number };
const ok = (data: unknown): Reply => ({ data, error: null, status: 200 });
const failed: Reply = { data: null, error: { code: "57014" }, status: 500 };

function session(replies: Record<string, Reply>) {
  const query = (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => replies[table] ?? ok(null),
    };
    return chain;
  };
  return {
    from: query,
    rpc: async (name: string) => replies[name] ?? ok(null),
  } as unknown as SupabaseClient;
}

const NOW = new Date("2026-12-28T12:00:00Z");
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Settings data of the Diagnosis cards", () => {
  it("DASH-20 DGN-36 DGN-49 reads the username, the next time, the switch and the goal", async () => {
    const data = await loadDiagnosisSettings(
      session({
        leetcode_profiles: ok({ username: "someone", imported_at: "2026-12-27T10:00:00+00:00" }),
        get_leetcode_next_import: ok("2026-12-29T10:00:00.5+00:00"),
        ai_notices: ok({ feature: "weekly_summary" }),
        account_settings: ok({ diagnosis_goal: 50 }),
      }),
      NOW,
    );
    expect(data).toEqual({
      profile: { username: "someone", importedAt: "2026-12-27T10:00:00+00:00" },
      nextImportAt: "2026-12-29T10:00:00.500Z",
      summary: "on",
      goal: 50,
    });
  });

  it("DGN-05 DGN-36 DGN-49 no rows: nothing saved, import allowed, switch off, default goal", async () => {
    expect(await loadDiagnosisSettings(session({}), NOW)).toEqual({
      profile: { username: null, importedAt: null },
      nextImportAt: null,
      summary: "off",
      goal: 30,
    });
    const past = session({ get_leetcode_next_import: ok("2026-12-28T11:00:00Z") });
    expect((await loadDiagnosisSettings(past, NOW)).nextImportAt).toBeNull();
  });

  it("DASH-20 each part fails on its own", async () => {
    const next = await loadDiagnosisSettings(session({ get_leetcode_next_import: failed }), NOW);
    expect(next.profile).not.toBeNull();
    expect(next.nextImportAt).toBeNull();
    const all = await loadDiagnosisSettings(
      session({ leetcode_profiles: failed, ai_notices: failed, account_settings: failed }),
      NOW,
    );
    expect(all).toMatchObject({ profile: null, summary: "unknown", goal: null });
  });

  it("DGN-05 DASH-20 a get_leetcode_next_import that does not exist yet: no time, the card data stays, only a code is logged", async () => {
    const logged: string[] = [];
    vi.mocked(console.error).mockImplementation((line) => {
      logged.push(String(line));
    });
    const missing: Reply = {
      data: null,
      error: {
        code: "PGRST202",
        message: "Could not find the function zz-secret",
      } as Reply["error"],
      status: 404,
    };
    const data = await loadDiagnosisSettings(
      session({
        leetcode_profiles: ok({ username: "someone", imported_at: null }),
        get_leetcode_next_import: missing,
      }),
      NOW,
    );
    expect(data).toMatchObject({ profile: { username: "someone" }, nextImportAt: null });
    expect(logged.join("")).toContain("PGRST202");
    expect(logged.join("")).not.toContain("zz-secret");
  });
});
