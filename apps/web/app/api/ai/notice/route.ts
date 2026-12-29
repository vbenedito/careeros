/**
 * POST /api/ai/notice { feature: "weekly_summary", provider } → 200 { accepted: true }
 * **Continue** on the one-time AI notice (DGN-31). Stores the acceptance only: nothing is sent to
 * the AI provider here. `provider` is the one the user read about, not the one in use now: after a
 * change of provider an old page stores an acceptance that does not count, and the next view shows
 * the new notice (DGN-57). 404 while `DIAGNOSIS_ENABLED` is off (DGN-56).
 *
 * DELETE /api/ai/notice { feature: "weekly_summary" } → 200 { accepted: false }
 * The **Weekly summary** switch, off (DGN-36): the notice and the paragraph are deleted together.
 * Never gated: removing data is always allowed (DGN-56).
 */
import { AiNoticeOffRequestSchema, AiNoticeRequestSchema } from "@careeros/shared";
import { diagnosisEnabled } from "@/lib/env";
import { fail, json } from "@/lib/http/json";
import { rpcFailure } from "@/lib/leetcode/rpc-failure";
import { isSameOrigin } from "@/lib/security/origin";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

export async function POST(request: Request) {
  // DGN-56: until the release the feature does not exist.
  if (!diagnosisEnabled()) return fail(404, "NOT_FOUND");
  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN");
  if (!(await getCurrentUser())) return fail(401, "NOT_AUTHENTICATED");

  const body = AiNoticeRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "INVALID_REQUEST");

  const supabase = await createClient();
  const { error, status } = await supabase.rpc("accept_ai_notice", {
    p_feature: body.data.feature,
    p_provider: body.data.provider,
  });
  if (error) return rpcFailure("ai.notice_failed", error, status);
  return json({ accepted: true });
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN");
  if (!(await getCurrentUser())) return fail(401, "NOT_AUTHENTICATED");

  const body = AiNoticeOffRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "INVALID_REQUEST");

  // The schema allows `weekly_summary` only, so the function takes no argument.
  const supabase = await createClient();
  const { error, status } = await supabase.rpc("turn_off_weekly_summary");
  if (error) return rpcFailure("ai.notice_off_failed", error, status);
  return json({ accepted: false });
}
