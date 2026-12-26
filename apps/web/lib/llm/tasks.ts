import "server-only";
import {
  WEEKLY_SUMMARY,
  type WeeklySummaryInput,
  WeeklySummaryInputSchema,
  type WeeklySummaryOutput,
  WeeklySummaryOutputSchema,
} from "@careeros/shared";
import type { z } from "zod";
import { WEEKLY_SUMMARY_PROMPT } from "./prompts/weekly-summary";

/** Input and output of each task. v2.0 has one (DGN-38). */
export interface LlmTasks {
  weekly_summary: { input: WeeklySummaryInput; output: WeeklySummaryOutput };
}
export type LlmTaskName = keyof LlmTasks;

export interface LlmTaskConfig<T extends LlmTaskName> {
  model: string;
  system: string;
  inputSchema: z.ZodType<LlmTasks[T]["input"]>;
  outputSchema: z.ZodType<LlmTasks[T]["output"]>;
  /** The same shape as JSON Schema for the provider. Lengths are checked by `outputSchema` only. */
  outputJsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
  timeoutMs: number;
}

export const LLM_TASKS: { readonly [T in LlmTaskName]: LlmTaskConfig<T> } = {
  weekly_summary: {
    // O12: the smallest current Claude model. Id checked on 2026-12-26:
    // https://platform.claude.com/docs/en/models/haiku-5-5/overview
    model: "claude-haiku-5-5",
    system: WEEKLY_SUMMARY_PROMPT,
    inputSchema: WeeklySummaryInputSchema,
    outputSchema: WeeklySummaryOutputSchema,
    outputJsonSchema: {
      type: "object",
      properties: { paragraph: { type: "string" } },
      required: ["paragraph"],
      additionalProperties: false,
    },
    maxOutputTokens: WEEKLY_SUMMARY.WEEKLY_SUMMARY_MAX_OUTPUT_TOKENS,
    timeoutMs: WEEKLY_SUMMARY.WEEKLY_SUMMARY_TIMEOUT_MS,
  },
};

/**
 * DGN-41: USD per million tokens, by model id. Checked on 2026-12-26:
 * https://platform.claude.com/docs/en/about-claude/pricing
 * Haiku 5.5 costs 5 times more for a prompt over 100,000 tokens; the input schema keeps every
 * prompt far below that (tested). When a task changes model, keep the old model's row at least until
 * the next month starts: a recorded model without a price turns AI calls off.
 */
export const LLM_PRICES_USD_PER_MTOK: Readonly<Record<string, { input: number; output: number }>> =
  {
    "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  };
