/**
 * Reads what the diagnosis needs and runs the rules (DGN-20..27, DGN-49..54): the catalog, the
 * goal, the last import and the tracked days. Everything is read with the user's session (RLS). All or nothing: when one read
 * fails there is no diagnosis, because partial data would show wrong gaps.
 */
import "server-only";
import { DIAGNOSIS, type Diagnosis, diagnose } from "@careeros/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyLoadError, type LoadErrorKind } from "@/lib/dashboard/load-error";
import { logDbError } from "@/lib/leetcode/import";

export type DiagnosisResult =
  /** `goal` and `hasUsername` are for the page (DGN-46, DGN-55). The username itself is not read. */
  | { ok: true; diagnosis: Diagnosis; goal: number; hasUsername: boolean }
  /** The same reasons as `loadDashboard`: the caller retries `invalid-time-zone` in UTC (DASH-07). */
  | { ok: false; reason: "invalid-time-zone" | LoadErrorKind };

/** The API returns at most this many rows per request (`max_rows`, supabase/config.toml). */
export const PAGE_ROWS = 1000;
/** Far above the catalog (over 3,000 problems). More rows than this fail the read. */
export const MAX_PAGES = 20;

interface Reply {
  data: unknown;
  error: { code?: string; message?: string } | null;
  status: number;
}
class ReadError extends Error {
  constructor(readonly reply: Reply) {
    super("read failed");
  }
}

function rowsOf<Row>(reply: Reply): Row[] {
  if (reply.error || !Array.isArray(reply.data)) throw new ReadError(reply);
  return reply.data as Row[];
}

/** Every row, page by page, until a short page. The query must have a total order. */
async function readAll<Row>(page: (from: number, to: number) => PromiseLike<Reply>) {
  const rows: Row[] = [];
  for (let from = 0; from < MAX_PAGES * PAGE_ROWS; from += PAGE_ROWS) {
    const next = rowsOf<Row>(await page(from, from + PAGE_ROWS - 1));
    rows.push(...next);
    if (next.length < PAGE_ROWS) return rows;
  }
  throw new ReadError({ data: null, error: { code: "too_many_rows" }, status: 200 });
}

interface ProfileRow {
  solved_easy: number;
  solved_medium: number;
  solved_hard: number;
  solved_all: number;
  /** Null with a saved username and no import; the four counts are then null too (DATA-20). */
  imported_at: string | null;
}
interface ProblemRow {
  slug: string;
  topic_slugs: string[];
}

/** `timeZone` is already validated by `resolveTimeZone` (DASH-07). Never throws. */
export async function loadDiagnosis(
  session: SupabaseClient,
  timeZone: string,
  now: Date = new Date(),
): Promise<DiagnosisResult> {
  try {
    // No username, user id or slug is in a URL: RLS picks the user's rows, and the pages are counted.
    const [problems, settings, profiles, counts, tracked] = await Promise.all([
      readAll<ProblemRow>((from, to) =>
        session.from("problem_catalog").select("slug,topic_slugs").order("slug").range(from, to),
      ),
      session
        .from("account_settings")
        .select("diagnosis_goal")
        .then((reply) => rowsOf<{ diagnosis_goal: number }>(reply)),
      session
        .from("leetcode_profiles")
        .select("solved_easy,solved_medium,solved_hard,solved_all,imported_at")
        .then((reply) => rowsOf<ProfileRow>(reply)),
      readAll<{ topic_slug: string; solved: number; last_accepted_at: string | null }>((from, to) =>
        session
          .from("leetcode_topic_counts")
          .select("topic_slug,solved,last_accepted_at")
          .order("topic_slug")
          .range(from, to),
      ),
      readAll<{ domain: string; problem_slug: string; last_day: string }>((from, to) =>
        session
          .rpc("get_problem_last_days", { p_tz: timeZone })
          .order("domain")
          .order("problem_slug")
          .range(from, to),
      ),
    ]);
    const profile = profiles[0];
    // DGN-49: no row means the default goal.
    const goal = settings[0]?.diagnosis_goal ?? DIAGNOSIS.DGN_GOAL_DEFAULT;
    const diagnosis = diagnose({
      catalog: {
        problems: problems.map((p) => ({ slug: p.slug, topicSlugs: p.topic_slugs })),
      },
      goal,
      import: profile?.imported_at
        ? {
            solved: {
              easy: profile.solved_easy,
              medium: profile.solved_medium,
              hard: profile.solved_hard,
              all: profile.solved_all,
            },
            importedAt: profile.imported_at,
            topics: counts.map((t) => ({
              slug: t.topic_slug,
              solved: t.solved,
              lastAcceptedAt: t.last_accepted_at,
            })),
          }
        : null,
      tracked: tracked.map((t) => ({
        domain: t.domain,
        problemSlug: t.problem_slug,
        lastDay: t.last_day,
      })),
      now,
      timeZone,
    });
    // DATA-20: the row exists as soon as a username is saved.
    return { ok: true, diagnosis, goal, hasUsername: profile !== undefined };
  } catch (error) {
    const { error: cause, status } = error instanceof ReadError ? error.reply : {};
    if (cause?.message === "INVALID_TIME_ZONE") return { ok: false, reason: "invalid-time-zone" };
    logDbError("diagnosis.load_failed", { code: cause?.code ?? "unexpected" }, status);
    return {
      ok: false,
      reason: classifyLoadError({ status: status ?? 0, code: cause?.code ?? "" }),
    };
  }
}
