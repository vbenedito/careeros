/**
 * The weekly AI paragraph (specs/v2/01-diagnosis.md §4.4): what the model gets and gives (DGN-32,
 * DGN-33), and what the two routes answer and take (DGN-30, DGN-31).
 * The model's two schemas are strict: a field that is not listed (email, username, slug, title…) is refused,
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

/** DGN-31, DGN-36: the body of `POST` and `DELETE /api/ai/notice`. */
export const AiNoticeRequestSchema = z.strictObject({ feature: z.enum(["weekly_summary"]) });

/** The reply of `POST /api/diagnosis/summary`. The times are ISO UTC times. */
export const WeeklySummaryReplySchema = z.discriminatedUnion("status", [
  /** The stored paragraph, younger than `WEEKLY_SUMMARY_INTERVAL_D` days (DGN-29). Plain text. */
  z.strictObject({
    status: z.literal("ready"),
    paragraph: WeeklySummaryOutputSchema.shape.paragraph,
    createdAt: z.iso.datetime(),
  }),
  /** The notice is not accepted (DGN-31). */
  z.strictObject({ status: z.literal("notice") }),
  /** One was written less than 7 days ago and is not stored any more (DGN-30). */
  z.strictObject({ status: z.literal("not_due"), nextAt: z.iso.datetime() }),
  /** No topic has a status or a date (DGN-30). */
  z.strictObject({ status: z.literal("no_data") }),
  /** Another view is writing it now. */
  z.strictObject({ status: z.literal("busy") }),
  /** AI is off, the cap is reached, or a try failed less than 60 minutes ago (DGN-35). */
  z.strictObject({ status: z.literal("unavailable") }),
]);
export type WeeklySummaryReply = z.infer<typeof WeeklySummaryReplySchema>;
