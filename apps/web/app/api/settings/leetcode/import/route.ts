/**
 * POST /api/settings/leetcode/import → 200 { import: LeetCodeImportOutcome }
 * **Import again** (DGN-04). No body. Every outcome is 200, refusals included: the browser needs
 * the typed outcome and its `nextAllowedAt` (DGN-05).
 */
import { diagnosisEnabled } from "@/lib/env";
import { fail, json } from "@/lib/http/json";
import { importLeetCodeProfile } from "@/lib/leetcode/import";
import { isSameOrigin } from "@/lib/security/origin";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

export async function POST(request: Request) {
  // DGN-56: until the release the feature does not exist. DELETE routes are never gated.
  if (!diagnosisEnabled()) return fail(404, "NOT_FOUND");
  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN");
  const user = await getCurrentUser();
  if (!user) return fail(401, "NOT_AUTHENTICATED");

  const session = await createClient();
  return json({ import: await importLeetCodeProfile(user.id, { session }) });
}
