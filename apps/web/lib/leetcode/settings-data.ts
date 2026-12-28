/**
 * What the two Diagnosis cards of Settings show (DASH-20), read with the user's session (RLS). Each
 * part fails on its own: null or "unknown" makes its card say so, the others still work.
 */
import "server-only";
import { DIAGNOSIS } from "@careeros/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logDbError } from "@/lib/leetcode/import";

export interface LeetCodeCardData {
  username: string | null;
  importedAt: string | null;
}

export interface DiagnosisSettings {
  profile: LeetCodeCardData | null;
  /** DGN-05: null = an import is allowed now, or the time could not be read. */
  nextImportAt: string | null;
  /** DGN-36: on = the notice row exists. */
  summary: "on" | "off" | "unknown";
  goal: number | null;
}

export async function loadDiagnosisSettings(
  session: SupabaseClient,
  now: Date = new Date(),
): Promise<DiagnosisSettings> {
  const [profile, next, notice, account] = await Promise.all([
    session.from("leetcode_profiles").select("username,imported_at").maybeSingle(),
    session.rpc("get_leetcode_next_import"),
    session.from("ai_notices").select("feature").eq("feature", "weekly_summary").maybeSingle(),
    session.from("account_settings").select("diagnosis_goal").maybeSingle(),
  ]);
  for (const [event, { error, status }] of [
    ["settings.profile_failed", profile],
    ["settings.next_import_failed", next],
    ["settings.notice_failed", notice],
    ["settings.goal_failed", account],
  ] as const) {
    if (error) logDbError(event, error, status);
  }
  const at = typeof next.data === "string" ? Date.parse(next.data) : Number.NaN;
  return {
    profile: profile.error
      ? null
      : {
          username: profile.data?.username ?? null,
          importedAt: profile.data?.imported_at ?? null,
        },
    nextImportAt: at > now.getTime() ? new Date(at).toISOString() : null,
    summary: notice.error ? "unknown" : notice.data ? "on" : "off",
    goal: account.error ? null : (account.data?.diagnosis_goal ?? DIAGNOSIS.DGN_GOAL_DEFAULT),
  };
}
