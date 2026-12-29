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

/** The model is not here: the setting `AI_MODEL` picks it from `lib/ai-models.ts` (DGN-57). */
export interface LlmTaskConfig<T extends LlmTaskName> {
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
