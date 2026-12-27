import "server-only";
import type { LeetCodeImportOutcome } from "@careeros/shared";
import { leetcodeGraphqlUrl, leetcodeImportEnabled, siteUrl } from "@/lib/env";
import { errorFields, logServerError } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";
import { readPublicProfile } from "./client";
import { type CatalogRow, importCounts } from "./topics";

export interface LeetCodeImportDeps {
  /** The user's session: reads the catalog under RLS. */
  session: Awaited<ReturnType<typeof createClient>>;
  /** Service role, for the three import functions only (DATA-20). */
  admin?: typeof createAdminClient;
  fetcher?: typeof fetch;
}

type Admin = ReturnType<typeof createAdminClient>;
type Claim = { userId: string; claimId: string };

/**
 * DGN-43: a code and a status, for every read and write of diagnosis data. The message and details of a database error are dropped, because
 * they can repeat a value (the username, a count).
 */
export function logDbError(event: string, error: { code?: unknown }, status?: number) {
  const { code } = errorFields(error);
  logServerError(event, { code, status: status ?? null });
}

/**
 * Frees the one slot (DGN-06) and, after a block, pauses every import (DGN-08). The database call is
 * tried twice, so one failure does not lose the pause; LeetCode is not called again. Never throws,
 * so it cannot hide the result of the import.
 */
async function release(admin: Admin, claim: Claim, blocked: boolean) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { error, status } = await admin.rpc("fail_leetcode_import", {
        p_user_id: claim.userId,
        p_claim_id: claim.claimId,
        p_blocked: blocked,
      });
      if (!error) return;
      if (attempt === 2) logDbError("leetcode.release_failed", error, status);
    } catch {
      if (attempt === 2) logServerError("leetcode.release_failed", { code: "unexpected" });
    }
  }
}

/** The import of one claim. `stored` is the only case that leaves the slot freed already. */
async function runClaim(
  admin: Admin,
  claim: Claim,
  username: string,
  deps: LeetCodeImportDeps,
): Promise<{ outcome: LeetCodeImportOutcome; stored?: true; blocked?: true }> {
  const unavailable = { outcome: { status: "unavailable" } } as const;

  const result = await readPublicProfile(username, {
    url: leetcodeGraphqlUrl(),
    siteUrl: siteUrl(),
    ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
  });
  if (result.kind === "not_found") return { outcome: { status: "not_found" } };
  if (result.kind === "blocked") {
    logServerError("leetcode.blocked", { status: result.status });
    return { ...unavailable, blocked: true };
  }
  if (result.kind === "failed") {
    logServerError("leetcode.import_failed", { code: result.code, status: result.status });
    return unavailable;
  }

  const slugs = [...new Set(result.recent.data.recentAcSubmissionList.map((s) => s.titleSlug))];
  let catalog: CatalogRow[] = [];
  if (slugs.length > 0) {
    // An RPC, so the solved slugs travel in a POST body and not in a URL that gateway logs keep.
    const read = await deps.session.rpc("get_catalog_topics", { p_slugs: slugs });
    if (read.error) {
      logDbError("leetcode.catalog_failed", read.error, read.status);
      return unavailable;
    }
    catalog = read.data as CatalogRow[];
  }

  const counts = importCounts(result.profile, result.recent, catalog);
  const { data, error, status } = await admin.rpc("finish_leetcode_import", {
    p_user_id: claim.userId,
    p_claim_id: claim.claimId,
    p_solved_easy: counts.easy,
    p_solved_medium: counts.medium,
    p_solved_hard: counts.hard,
    p_solved_all: counts.all,
    p_topics: counts.topics,
  });
  if (error) {
    logDbError("leetcode.finish_failed", error, status);
    return unavailable;
  }
  if (data !== true) {
    // The username was changed or removed meanwhile, or the claim was replaced.
    logServerError("leetcode.finish_refused", {});
    return unavailable;
  }
  return { outcome: { status: "imported" }, stored: true };
}

/**
 * One import of the signed-in user (DGN-04..12). `userId` comes from the verified session only.
 * Never throws: every failure is an outcome, and the last good data stays (DGN-11).
 */
export async function importLeetCodeProfile(
  userId: string,
  deps: LeetCodeImportDeps,
): Promise<LeetCodeImportOutcome> {
  if (!leetcodeImportEnabled()) return { status: "turned_off" };

  let admin: Admin;
  let claim: Claim;
  let username: string;
  try {
    admin = (deps.admin ?? createAdminClient)();
    const { data, error, status } = await admin.rpc("begin_leetcode_import", {
      p_user_id: userId,
    });
    if (error) {
      logDbError("leetcode.begin_failed", error, status);
      return { status: "unavailable" };
    }
    const row = data[0];
    if (row.outcome === "cooldown" || row.outcome === "attempts") {
      return { status: row.outcome, nextAllowedAt: new Date(row.next_allowed_at).toISOString() };
    }
    if (row.outcome === "no_username" || row.outcome === "busy") return { status: row.outcome };
    if (row.outcome !== "ok") return { status: "unavailable" }; // `paused` (DGN-08)
    claim = { userId, claimId: row.claim_id };
    username = row.username;
  } catch {
    // A slot taken by a begin whose reply was lost ends with its lease (DATA-20).
    logServerError("leetcode.begin_failed", { code: "unexpected" });
    return { status: "unavailable" };
  }

  try {
    const { outcome, stored, blocked } = await runClaim(admin, claim, username, deps);
    if (!stored) await release(admin, claim, blocked === true);
    return outcome;
  } catch {
    logServerError("leetcode.import_failed", { code: "unexpected" });
    await release(admin, claim, false);
    return { status: "unavailable" };
  }
}
