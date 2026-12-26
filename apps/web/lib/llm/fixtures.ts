import type { WeeklySummaryInput } from "@careeros/shared";
import type { LlmCallRecord, LlmCallStore, LlmProvider, LlmProviderResult } from "./types";

/** Test helpers: an in-memory store and a fake provider. CI never calls the real one (DGN-38). */

export const INPUT: WeeklySummaryInput = {
  topics: [
    { name: "Graph", solved: 3, status: "gap", daysSince: 41, stale: true },
    { name: "Array", solved: 60, status: "strength", daysSince: "unknown", stale: false },
  ],
  solvedByDifficulty: { easy: 40, medium: 20, hard: 3, all: 63 },
};

export class MemoryStore implements LlmCallStore {
  calls: Array<LlmCallRecord & { at: Date }> = [];

  async tokensSince(since: Date) {
    const sums = new Map<string, { model: string; inputTokens: number; outputTokens: number }>();
    for (const call of this.calls.filter((c) => c.at >= since)) {
      const sum = sums.get(call.model) ?? { model: call.model, inputTokens: 0, outputTokens: 0 };
      sum.inputTokens += call.inputTokens;
      sum.outputTokens += call.outputTokens;
      sums.set(call.model, sum);
    }
    return [...sums.values()];
  }

  async record(call: LlmCallRecord) {
    this.calls.push({ ...call, at: new Date() });
  }
}

export const answer = (text: string | null): LlmProviderResult => ({
  ok: true,
  text,
  usage: { inputTokens: 700, outputTokens: 80 },
});

export const fakeProvider = (complete: LlmProvider["complete"]) => (): LlmProvider => ({
  complete,
});
