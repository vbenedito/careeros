import type { LedgerLoad } from "@/lib/admin/ledger";
import type { PostsLoad } from "@/lib/admin/posts";
import type { RepoLoad } from "@/lib/admin/repo";

/** What follows "unavailable": the HTTP status only, or why a 200 was unusable. */
export function unavailableNote(
  source:
    | Extract<LedgerLoad, { status: "unavailable" }>
    | Extract<RepoLoad, { status: "unavailable" }>
    | Extract<PostsLoad, { status: "unavailable" }>,
): string | null {
  if (source.httpStatus !== null) return `HTTP ${source.httpStatus}`;
  if (source.reason === "unreadable") return "unreadable response";
  if (source.reason === "truncated") return "listing truncated";
  return null;
}
