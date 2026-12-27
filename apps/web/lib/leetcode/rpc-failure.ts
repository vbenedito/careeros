import "server-only";
import { fail } from "@/lib/http/json";
import { logDbError } from "./import";

/** The reply to a failed RPC of the signed-in user: the username (DGN-01, DGN-03), the notice (DGN-31) or the goal (DGN-49). */
export function rpcFailure(event: string, error: { code?: unknown }, status?: number) {
  // The session ended, or the account was deleted, while this request was in flight.
  if (error.code === "PT401" || error.code === "23503") return fail(401, "NOT_AUTHENTICATED");
  if (error.code === "22023") return fail(400, "INVALID_REQUEST");
  logDbError(event, error, status);
  return fail(500, "INTERNAL");
}
