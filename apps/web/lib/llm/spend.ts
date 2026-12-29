import "server-only";
import { AI_MODELS, type AiModel } from "@/lib/ai-models";
import type { LlmCallStore } from "./types";

/** DGN-41: first instant of the calendar month in UTC. */
export function monthStartUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

const MODELS: Readonly<Record<string, AiModel>> = AI_MODELS;
const isCount = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;

/**
 * DGN-41: estimated cost of the month so far, in USD, or null when it cannot be known (the store
 * fails, a sum is not a number, or a model has no price). The caller then makes no call.
 */
export async function monthCostUsd(store: LlmCallStore, now: Date): Promise<number | null> {
  try {
    let usd = 0;
    for (const { model, inputTokens, outputTokens } of await store.tokensSince(
      monthStartUtc(now),
    )) {
      const price = Object.hasOwn(MODELS, model) ? MODELS[model]?.price : undefined;
      if (!price || !isCount(inputTokens) || !isCount(outputTokens)) return null;
      usd += (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
    }
    return usd;
  } catch {
    return null;
  }
}
