/** View-model of "This week's summary" (DGN-28..35): what each reply shows. Pure. */
import { AI_PROVIDER_NAMES, type AiProvider, type WeeklySummaryReply } from "@careeros/shared";
import { z } from "zod";
import { formatDate } from "./time";

export const SUMMARY_TITLE = "This week's summary";
export const AI_LABEL = "Written by AI. It can be wrong.";
/** DGN-31, word for word, with the provider in use (DGN-57). */
export const noticeText = (provider: AiProvider) =>
  `This summary is written by AI. To write it, CareerOS sends your numbers (solved counts per topic and per difficulty, each topic's status and days since practice) to ${AI_PROVIDER_NAMES[provider]}, our AI provider. It sends no email, name or LeetCode username.`;
export const LOADING_TEXT = "Loading this week's summary…";
export const WRITING_TEXT = "Writing this week's summary…";
export const DISMISSED_TEXT = "No summary for now. You'll be asked again on your next visit.";
/** DGN-35, word for word. */
export const UNAVAILABLE_TEXT =
  "This week's summary isn't available right now. Your numbers below are up to date.";
export const SESSION_ENDED_TEXT = "Your session ended. Sign in again.";
export const NOTICE_FAILED_TEXT = "Couldn't save your choice. Try again in a moment.";

export const NoticeAcceptedSchema = z.object({ accepted: z.literal(true) });

export type SummaryState =
  | { kind: "loading" }
  | { kind: "writing" }
  | { kind: "notice"; provider: AiProvider; error: string | null }
  | { kind: "ready"; paragraph: string }
  | { kind: "message"; text: string };

export function summaryState(reply: WeeklySummaryReply, timeZone: string): SummaryState {
  switch (reply.status) {
    case "ready":
      return { kind: "ready", paragraph: reply.paragraph };
    case "notice":
      return { kind: "notice", provider: reply.provider, error: null };
    case "not_due":
      return {
        kind: "message",
        text: `The next summary is due on ${formatDate(reply.nextAt, timeZone)}. Open this page after that day.`,
      };
    case "no_data":
      return {
        kind: "message",
        text: "There isn't enough data for a summary yet. It needs your LeetCode numbers or tracked problems.",
      };
    case "busy":
      return {
        kind: "message",
        text: "Your summary is being written in another window. Reload this page in a minute.",
      };
    case "unavailable":
      return { kind: "message", text: UNAVAILABLE_TEXT };
  }
}

/** A request that brought no usable reply. */
export function summaryFailure(status: number | null): SummaryState {
  return { kind: "message", text: status === 401 ? SESSION_ENDED_TEXT : UNAVAILABLE_TEXT };
}
