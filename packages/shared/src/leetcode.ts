/**
 * LeetCode profile import (specs/v2/01-diagnosis.md §4.1): the username request, the two replies of
 * LeetCode (DGN-09) and the outcome the import routes answer with. The reply schemas list only the
 * fields CareerOS reads; anything else LeetCode sends is dropped (DGN-10).
 */
import { z } from "zod";
import { LEETCODE, PROBLEMS } from "./constants";

/** DGN-01: the body of `PUT /api/settings/leetcode`. */
export const LeetCodeUsernameRequestSchema = z.strictObject({
  username: z
    .string()
    .max(LEETCODE.LEETCODE_USERNAME_MAX)
    .regex(LEETCODE.LEETCODE_USERNAME_PATTERN),
});

/** Up to nine digits: what `finish_leetcode_import` accepts. */
const Count = z.int().min(0).max(999_999_999);
/** GraphQL `errors` in a reply fail the parse (fail closed). */
const NoErrors = z.null().optional();
const DIFFICULTIES = ["All", "Easy", "Medium", "Hard"] as const;

const TagCounts = z
  .array(
    z.object({
      tagSlug: z.string().max(PROBLEMS.PROBLEM_SLUG_MAX).regex(PROBLEMS.PROBLEM_SLUG_PATTERN),
      problemsSolved: Count,
    }),
  )
  .max(200);

export const LeetCodeProfileReplySchema = z.object({
  errors: NoErrors,
  data: z.object({
    matchedUser: z.object({
      submitStatsGlobal: z.object({
        acSubmissionNum: z
          .array(z.object({ difficulty: z.string(), count: Count }))
          // Each difficulty exactly once.
          .refine((list) =>
            DIFFICULTIES.every((d) => list.filter((e) => e.difficulty === d).length === 1),
          ),
      }),
      tagProblemCounts: z.object({
        advanced: TagCounts,
        intermediate: TagCounts,
        fundamental: TagCounts,
      }),
    }),
  }),
});
export type LeetCodeProfileReply = z.infer<typeof LeetCodeProfileReplySchema>;

export const LeetCodeRecentReplySchema = z.object({
  errors: NoErrors,
  data: z.object({
    recentAcSubmissionList: z
      .array(
        z.object({
          titleSlug: z.string(),
          /** Unix time in seconds. Ten digits keep the year below 2287. */
          timestamp: z.string().regex(/^\d{1,10}$/),
        }),
      )
      .max(LEETCODE.LEETCODE_RECENT_AC_LIMIT),
  }),
});
export type LeetCodeRecentReply = z.infer<typeof LeetCodeRecentReplySchema>;

/**
 * What happened to an import (DGN-05, DGN-06, DGN-11, DGN-12). No username and no number: the pages
 * read the stored data themselves. `nextAllowedAt` is an ISO UTC time.
 */
export const LeetCodeImportOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("imported") }),
  z.strictObject({ status: z.literal("not_found") }),
  /** Block, pause, timeout, invalid reply or a server failure. */
  z.strictObject({ status: z.literal("unavailable") }),
  z.strictObject({ status: z.literal("busy") }),
  z.strictObject({ status: z.literal("cooldown"), nextAllowedAt: z.iso.datetime() }),
  z.strictObject({ status: z.literal("attempts"), nextAllowedAt: z.iso.datetime() }),
  z.strictObject({ status: z.literal("turned_off") }),
  z.strictObject({ status: z.literal("no_username") }),
]);
export type LeetCodeImportOutcome = z.infer<typeof LeetCodeImportOutcomeSchema>;
