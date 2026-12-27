/**
 * POST /api/ai/notice { feature: "weekly_summary" } → 200 { accepted: true }
 * **Continue** on the one-time AI notice (DGN-31). Stores the acceptance only: nothing is sent to
 * the AI provider here.
 */
import { AiNoticeRequestSchema } from "@careeros/shared";
import { fail, json } from "@/lib/http/json";
import { rpcFailure } from "@/lib/leetcode/rpc-failure";
import { isSameOrigin } from "@/lib/security/origin";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN");
  if (!(await getCurrentUser())) return fail(401, "NOT_AUTHENTICATED");

  const body = AiNoticeRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "INVALID_REQUEST");

  const supabase = await createClient();
  const { error, status } = await supabase.rpc("accept_ai_notice", {
    p_feature: body.data.feature,
  });
  if (error) return rpcFailure("ai.notice_failed", error, status);
  return json({ accepted: true });
}
