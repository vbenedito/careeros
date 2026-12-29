/**
 * DGN-57: the AI models that the setting `AI_MODEL` can pick. Pure and without imports that run, so
 * the production build check can load it. To add a model of a provider in the list, add its row; a new
 * provider also needs an adapter (`lib/llm`), its key (`env.ts`), its privacy facts
 * (`lib/diagnosis/privacy.ts`) and the answers V1..V4 in ADR-0016 (DGN-44).
 */
import type { AiProvider } from "@careeros/shared";

export interface AiModel {
  provider: AiProvider;
  /** USD per million tokens, for the spend cap (DGN-41). */
  price: { input: number; output: number };
}

/**
 * Keep the row of a model that is no longer used at least until the next month starts: a recorded
 * model without a price turns AI calls off.
 */
export const AI_MODELS = {
  // Checked on 2026-12-26: https://platform.claude.com/docs/en/models/haiku-5-5/overview and
  // https://platform.claude.com/docs/en/about-claude/pricing. It costs 5 times more for a prompt over
  // 100,000 tokens; the input schema keeps every prompt far below that (tested).
  "claude-haiku-5-5": { provider: "anthropic", price: { input: 0.1, output: 0.5 } },
  // Checked on 2026-12-29: https://developers.openai.com/api/docs/models/gpt-6-luna and
  // https://developers.openai.com/api/docs/pricing. Input costs 0.10, and 0.125 when OpenAI writes it
  // to its cache: the higher price, so the cap is never late.
  "gpt-6-luna": { provider: "openai", price: { input: 0.125, output: 0.5 } },
} as const satisfies Record<string, AiModel>;

export type AiModelId = keyof typeof AI_MODELS;

/** Without `AI_MODEL`. */
export const DEFAULT_AI_MODEL: AiModelId = "claude-haiku-5-5";

/** Missing or blank = the default; a model that is not in the list = null, which keeps AI off. */
export function resolveAiModel(raw: string | undefined): AiModelId | null {
  const id = raw?.trim();
  if (!id) return DEFAULT_AI_MODEL;
  return Object.hasOwn(AI_MODELS, id) ? (id as AiModelId) : null;
}
