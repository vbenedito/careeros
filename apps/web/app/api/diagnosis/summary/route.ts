/**
 * POST /api/diagnosis/summary → 200 WeeklySummaryReply (DGN-28..35). No body.
 * Returns this week's paragraph, or writes it when it is due. Every outcome is 200, refusals and
 * failures included: the page shows its numbers either way. Nothing of the input or the paragraph is
 * logged (DGN-43).
 */
import { cookies } from "next/headers";
import { resolveTimeZone, TZ_COOKIE } from "@/lib/dashboard/time-zone";
import { weeklySummary } from "@/lib/diagnosis/weekly-summary";
import { diagnosisEnabled } from "@/lib/env";
import { fail, json } from "@/lib/http/json";
import { databaseLlmCallStore, generate } from "@/lib/llm";
import { isSameOrigin } from "@/lib/security/origin";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

/** Seconds, a literal for Next.js (`ROUTE_MAX_MS` in the flow). Shorter than the lease of the claim (120 s, DATA-22), so a claim outlives its request. */
export const maxDuration = 60;

export async function POST(request: Request) {
  // DGN-56: until the release the feature does not exist. DELETE routes are never gated.
  if (!diagnosisEnabled()) return fail(404, "NOT_FOUND");
  const startedAt = performance.now();
  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN");
  const user = await getCurrentUser();
  if (!user) return fail(401, "NOT_AUTHENTICATED");

  return json(
    await weeklySummary(user.id, {
      session: await createClient(),
      timeZone: resolveTimeZone((await cookies()).get(TZ_COOKIE)?.value),
      startedAt,
      write: (input, beforeCall) =>
        generate("weekly_summary", input, {
          userId: user.id,
          store: databaseLlmCallStore(),
          beforeCall,
        }),
    }),
  );
}
