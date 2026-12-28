/**
 * The LeetCode username of the signed-in account (DGN-01..05, DATA-20).
 *
 * PUT { username } → 200 { saved: true, import: LeetCodeImportOutcome }
 * Saves the username, then imports (DGN-04). The reply is 200 whenever the username was saved,
 * also when the import was refused or failed: `import` says which. Saving the same username again
 * changes nothing in the database and tries an import too; the cooldown decides (DGN-05).
 *
 * DELETE → 200 { removed: true }
 * Deletes the username and everything imported from it (DGN-03).
 *
 * Nothing of the request or of an error message is logged (DGN-43).
 */
import { LeetCodeUsernameRequestSchema } from "@careeros/shared";
import { diagnosisEnabled } from "@/lib/env";
import { fail, json } from "@/lib/http/json";
import { importLeetCodeProfile } from "@/lib/leetcode/import";
import { rpcFailure } from "@/lib/leetcode/rpc-failure";
import { isSameOrigin } from "@/lib/security/origin";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

export async function PUT(request: Request) {
  // DGN-56: until the release the feature does not exist. DELETE routes are never gated.
  if (!diagnosisEnabled()) return fail(404, "NOT_FOUND");
  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN");
  const user = await getCurrentUser();
  if (!user) return fail(401, "NOT_AUTHENTICATED");

  const body = LeetCodeUsernameRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "INVALID_REQUEST");

  const supabase = await createClient();
  const { error, status } = await supabase.rpc("save_leetcode_username", {
    p_username: body.data.username,
  });
  if (error) return rpcFailure("leetcode.save_failed", error, status);

  return json({
    saved: true,
    import: await importLeetCodeProfile(user.id, { session: supabase }),
  });
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN");
  if (!(await getCurrentUser())) return fail(401, "NOT_AUTHENTICATED");

  const supabase = await createClient();
  const { error, status } = await supabase.rpc("remove_leetcode_username");
  if (error) return rpcFailure("leetcode.remove_failed", error, status);
  return json({ removed: true });
}
