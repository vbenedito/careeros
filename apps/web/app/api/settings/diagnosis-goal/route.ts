/**
 * The diagnosis goal of the signed-in account (DGN-49, DATA-13).
 *
 * PUT { goal } → 200 { goal }
 * Solved problems per core topic, from 10 to 100. It needs no extension, so there is no feature
 * gate. The weekly paragraph is not touched (DGN-30).
 */
import { DiagnosisGoalRequestSchema } from "@careeros/shared";
import { diagnosisEnabled } from "@/lib/env";
import { fail, json } from "@/lib/http/json";
import { rpcFailure } from "@/lib/leetcode/rpc-failure";
import { isSameOrigin } from "@/lib/security/origin";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

export async function PUT(request: Request) {
  // DGN-56: until the release the feature does not exist. DELETE routes are never gated.
  if (!diagnosisEnabled()) return fail(404, "NOT_FOUND");
  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN");
  if (!(await getCurrentUser())) return fail(401, "NOT_AUTHENTICATED");

  const body = DiagnosisGoalRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "INVALID_REQUEST");

  const supabase = await createClient();
  const { error, status } = await supabase.rpc("set_diagnosis_goal", { p_goal: body.data.goal });
  if (error) return rpcFailure("diagnosis.goal_failed", error, status);
  return json({ goal: body.data.goal });
}
