/**
 * The weekly AI paragraph (DGN-28..35): returns the stored one, or writes a new one under the user's
 * claim (DATA-22). Logs hold a code and a status only (DGN-43).
 */
import "server-only";
import {
  type Diagnosis,
  WEEKLY_SUMMARY,
  type WeeklySummaryInput,
  type WeeklySummaryReply,
  weeklySummaryInput,
} from "@careeros/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FALLBACK_TZ } from "@/lib/dashboard/time-zone";
import { aiEnabled, aiProvider } from "@/lib/env";
import { logDbError } from "@/lib/leetcode/import";
import { logServerError } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadDiagnosis } from "./load";

/** The route's `maxDuration`: the platform stops the request then, whatever it is doing. */
export const ROUTE_MAX_MS = 60_000;
/** Kept free after the provider call: its metadata row, `finish` twice and the last read. */
export const AFTER_CALL_MS = 10_000;
/** From here on a call could be paid and then lost, so it is not started. */
export const LATEST_CALL_START_MS =
  ROUTE_MAX_MS - WEEKLY_SUMMARY.WEEKLY_SUMMARY_TIMEOUT_MS - AFTER_CALL_MS;

export interface WeeklySummaryDeps {
  /** The user's session: every read of user data, under RLS. */
  session: SupabaseClient;
  /** DASH-07: from the `tz` cookie, already validated. */
  timeZone: string;
  /** `performance.now()` when the request arrived. */
  startedAt: number;
  /**
   * The one provider call. The route passes `generate`: only a route may import the LLM stack
   * (DGN-37). `beforeCall` must run right before the provider is called and stop it unless true.
   */
  write: (
    input: WeeklySummaryInput,
    beforeCall: () => Promise<boolean>,
  ) => Promise<{ ok: true; output: { paragraph: string }; model: string } | { ok: false }>;
  /** Service role, for the five claim functions only. */
  admin?: () => SupabaseClient;
}

type Ready = Extract<WeeklySummaryReply, { status: "ready" }>;
type Claim = { p_user_id: string; p_claim_id: string };

const UNAVAILABLE: WeeklySummaryReply = { status: "unavailable" };
const INTERVAL_MS = WEEKLY_SUMMARY.WEEKLY_SUMMARY_INTERVAL_D * 24 * 3600_000;
const iso = (time: string) => new Date(time).toISOString();

/** Runs a claim function, a second time when the first fails. `null`: both failed. */
async function callTwice(
  admin: SupabaseClient,
  name: "finish_weekly_summary" | "fail_weekly_summary" | "release_weekly_summary",
  args: Claim & Record<string, string>,
): Promise<boolean | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { data, error, status } = await admin.rpc(name, args);
      if (!error) return data === true;
      if (attempt === 2) logDbError(`summary.${name}`, error, status);
    } catch {
      if (attempt === 2) logServerError(`summary.${name}`, { code: "unexpected" });
    }
  }
  return null;
}

/**
 * DGN-29: the stored paragraph while it is younger than 7 days and the notice is accepted, for
 * whichever provider: showing it sends nothing (DGN-57).
 */
async function readStored(session: SupabaseClient): Promise<Ready | null> {
  const [notice, summary] = await Promise.all([
    session.from("ai_notices").select("feature").eq("feature", "weekly_summary").maybeSingle(),
    session.from("diagnosis_summaries").select("paragraph,created_at").maybeSingle(),
  ]);
  for (const { error, status } of [notice, summary]) {
    if (error) {
      logDbError("summary.read_failed", error, status);
      throw new Error("read failed");
    }
  }
  const { paragraph, created_at: createdAt } = summary.data ?? {};
  if (!notice.data || !paragraph || !createdAt) return null;
  if (Date.now() - Date.parse(createdAt) >= INTERVAL_MS) return null;
  return { status: "ready", paragraph, createdAt: iso(createdAt) };
}

/** DGN-30: "at least one topic with a status or a date". */
const hasData = ({ topics }: Diagnosis) =>
  topics.some((t) => t.status !== "not_enough_data" || t.daysSince !== "unknown");

/** One try, under a claim. `ended`: the claim needs no `fail`. */
async function runClaim(
  admin: SupabaseClient,
  claim: Claim,
  { session, timeZone, startedAt, write }: WeeklySummaryDeps,
): Promise<{ reply: WeeklySummaryReply; ended: boolean }> {
  const failed = { reply: UNAVAILABLE, ended: false };

  // Read after `begin`: `check` and `finish` refuse when the import or the username changes from here on.
  let loaded = await loadDiagnosis(session, timeZone);
  if (!loaded.ok && loaded.reason === "invalid-time-zone" && timeZone !== FALLBACK_TZ) {
    loaded = await loadDiagnosis(session, FALLBACK_TZ);
  }
  if (!loaded.ok) return failed;
  const input = hasData(loaded.diagnosis) ? weeklySummaryInput(loaded.diagnosis) : null;
  if (!input) {
    await callTwice(admin, "release_weekly_summary", claim);
    return { reply: { status: "no_data" }, ended: true };
  }

  let changed = false;
  /** The last step before the numbers leave: the claim still holds, and there is time for the call. */
  const beforeCall = async () => {
    const { data, error, status } = await admin.rpc("check_weekly_summary", claim);
    if (error) {
      logDbError("summary.check_failed", error, status);
      return false;
    }
    if (data === false) changed = true;
    if (data !== true) return false;
    if (performance.now() - startedAt > LATEST_CALL_START_MS) {
      logServerError("summary.too_late", {});
      return false;
    }
    return true;
  };

  const written = await write(input, beforeCall);
  if (changed) {
    // The user withdrew, or the username or the import changed. Nothing was sent, so nothing waits.
    await callTwice(admin, "release_weekly_summary", claim);
    return { reply: UNAVAILABLE, ended: true };
  }
  if (!written.ok) return failed; // Logged by `generate` or above.

  // The call is paid: `finish` is tried twice, and a repeat of a stored one answers true again.
  const stored = await callTwice(admin, "finish_weekly_summary", {
    ...claim,
    p_paragraph: written.output.paragraph,
    p_model: written.model,
  });
  if (stored === null) return failed;
  if (!stored) {
    // The notice, the username or the import changed meanwhile, or the claim was replaced.
    logServerError("summary.finish_refused", {});
    return { reply: UNAVAILABLE, ended: true };
  }
  // Only what is stored is shown, with its own time.
  return { reply: (await readStored(session)) ?? UNAVAILABLE, ended: true };
}

/**
 * `userId` comes from the verified session only. Never throws: every failure is `unavailable`
 * (DGN-35), and the claim is ended so that the next try waits (DGN-30).
 */
export async function weeklySummary(
  userId: string,
  deps: WeeklySummaryDeps,
): Promise<WeeklySummaryReply> {
  let admin: SupabaseClient;
  let claim: Claim;
  try {
    const stored = await readStored(deps.session);
    if (stored) return stored;
    // DGN-40: nothing is written while AI is off, not even a claim.
    if (!aiEnabled()) return UNAVAILABLE;

    admin = (deps.admin ?? createAdminClient)();
    // DGN-57: the provider that `generate` will call, so the notice must be accepted for it.
    const provider = aiProvider();
    const { data, error, status } = await admin.rpc("begin_weekly_summary", {
      p_user_id: userId,
      p_provider: provider,
    });
    if (error) {
      logDbError("summary.begin_failed", error, status);
      return UNAVAILABLE;
    }
    const row = data[0];
    if (row.outcome === "notice") return { status: "notice", provider };
    if (row.outcome === "busy") return { status: "busy" };
    if (row.outcome === "not_due") {
      // Another view may have stored it since the read above.
      const other = await readStored(deps.session);
      return other ?? { status: "not_due", nextAt: iso(row.next_at) };
    }
    if (row.outcome !== "ok") return UNAVAILABLE; // `retry_wait`, `no_account`
    claim = { p_user_id: userId, p_claim_id: row.claim_id };
  } catch {
    // A claim whose reply was lost ends with its lease and counts as a failed try (DATA-22).
    logServerError("summary.begin_failed", { code: "unexpected" });
    return UNAVAILABLE;
  }

  try {
    const { reply, ended } = await runClaim(admin, claim, deps);
    if (!ended) await callTwice(admin, "fail_weekly_summary", claim);
    return reply;
  } catch {
    logServerError("summary.failed", { code: "unexpected" });
    // Changes nothing when `finish` already ended the claim.
    await callTwice(admin, "fail_weekly_summary", claim);
    return UNAVAILABLE;
  }
}
