/**
 * DGN-32, DGN-33: what the weekly AI paragraph gets and gives (specs/v2/01-diagnosis.md §4.4).
 * Both schemas are strict: a field that is not listed (email, username, slug, title…) is refused,
 * not dropped, so personal data cannot reach the provider by accident.
 */
import { z } from "zod";
import { WEEKLY_SUMMARY } from "./constants";

/** Not known: no import, or no date for the topic (DGN-23). Never sent as 0. */
const UNKNOWN = z.literal("unknown");
const Count = z.int().min(0).max(1_000_000);

export const WeeklySummaryInputSchema = z.strictObject({
  topics: z
    .array(
      z.strictObject({
        /** Topic display name from the catalog (DGN-15). */
        name: z.string().trim().min(1).max(60),
        solved: Count.or(UNKNOWN),
        status: z.enum(["strength", "steady", "gap", "not_enough_data"]),
        daysSince: Count.or(UNKNOWN),
        /** DGN-24: "Not practiced for a while". */
        stale: z.boolean(),
      }),
    )
    .min(1)
    .max(100),
  /** DGN-25; "unknown" with no import. */
  solvedByDifficulty: z
    .strictObject({ easy: Count, medium: Count, hard: Count, all: Count })
    .or(UNKNOWN),
});
export type WeeklySummaryInput = z.infer<typeof WeeklySummaryInputSchema>;

/** DGN-33: the only shape accepted from the model. Shown as plain text (DGN-34). */
export const WeeklySummaryOutputSchema = z.strictObject({
  paragraph: z.string().trim().min(1).max(WEEKLY_SUMMARY.WEEKLY_SUMMARY_MAX_CHARS),
});
export type WeeklySummaryOutput = z.infer<typeof WeeklySummaryOutputSchema>;
