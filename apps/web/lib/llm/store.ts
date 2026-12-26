import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { LlmCallStore } from "./types";

/**
 * The `ai_calls` table (DATA-24, DGN-41, DGN-42), written and summed with the secret key: no client
 * role can reach it. Every failure rejects, so an unreadable month is never taken for a free one
 * (`monthCostUsd` answers null and no call is made). The errors are fixed texts: a database message
 * can hold row values (DGN-43). The client is created on first use, inside the promise.
 */
export function databaseLlmCallStore(createClient = createAdminClient): LlmCallStore {
  return {
    async tokensSince(since) {
      const { data, error } = await createClient().rpc("get_ai_usage_since", {
        p_since: since.toISOString(),
      });
      if (error || !Array.isArray(data)) throw new Error("ai_calls read failed");
      return data.map((row) => ({
        model: row.model,
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
      }));
    },

    async record(call) {
      const { error } = await createClient().from("ai_calls").insert({
        user_id: call.userId,
        task: call.task,
        model: call.model,
        input_tokens: call.inputTokens,
        output_tokens: call.outputTokens,
        latency_ms: call.latencyMs,
        status: call.status,
      });
      if (error) throw new Error("ai_calls insert failed");
    },
  };
}
