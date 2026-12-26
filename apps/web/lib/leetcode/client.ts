import "server-only";
import {
  LEETCODE,
  type LeetCodeProfileReply,
  LeetCodeProfileReplySchema,
  type LeetCodeRecentReply,
  LeetCodeRecentReplySchema,
} from "@careeros/shared";
import pkg from "@/package.json";

/**
 * The two anonymous requests of one import (DGN-07..09, DGN-11). No cookies, no retry, no redirect
 * followed. Nothing of a reply leaves this file except the validated fields; caught errors and
 * error bodies are dropped, because they can repeat the username (DGN-43).
 */

export const LEETCODE_USER_AGENT_VERSION = pkg.version;
/** A real reply is a few kilobytes. */
const MAX_BODY_BYTES = 256 * 1024;

const PROFILE_QUERY = `query profile($username: String!) {
  matchedUser(username: $username) {
    submitStatsGlobal { acSubmissionNum { difficulty count } }
    tagProblemCounts {
      advanced { tagSlug problemsSolved }
      intermediate { tagSlug problemsSolved }
      fundamental { tagSlug problemsSolved }
    }
  }
}`;
const RECENT_QUERY = `query recent($username: String!, $limit: Int!) {
  recentAcSubmissionList(username: $username, limit: $limit) { titleSlug timestamp }
}`;

export type LeetCodeFailure =
  /** DGN-08: stop, and pause every import. */
  | { kind: "blocked"; status: number }
  | {
      kind: "failed";
      code: "timeout" | "network_error" | "http_error" | "graphql_errors" | "invalid_reply";
      status: number | null;
    };

export type LeetCodeProfileResult =
  | { kind: "ok"; profile: LeetCodeProfileReply; recent: LeetCodeRecentReply }
  | { kind: "not_found" }
  | LeetCodeFailure;

export interface LeetCodeClientOptions {
  url: string;
  /** For the User-Agent (LEETCODE_USER_AGENT). */
  siteUrl: string;
  fetcher?: typeof fetch;
}

type Reply = { kind: "json"; body: unknown; status: number } | LeetCodeFailure;

/** The body, cut at the cap: `complete` is false when there was more. */
async function readCapped(
  response: Response,
  within: <T>(work: Promise<T>) => Promise<T>,
): Promise<{ text: string; complete: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { text: "", complete: true };
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await within(reader.read());
      if (done) return { text: text + decoder.decode(), complete: true };
      size += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (size > MAX_BODY_BYTES) return { text, complete: false };
    }
  } finally {
    // Frees the connection when the body was not read to the end.
    reader.cancel().catch(() => {});
  }
}

/** One POST, with one deadline for the reply and its body. */
async function post(
  options: LeetCodeClientOptions,
  query: string,
  variables: Record<string, string | number>,
): Promise<Reply> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, LEETCODE.LEETCODE_IMPORT_TIMEOUT_MS);
  });
  deadline.catch(() => {});
  const within = <T>(work: Promise<T>) => Promise.race([work, deadline]);
  let status: number | null = null;
  try {
    const response = await within(
      (options.fetcher ?? fetch)(options.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": `CareerOS/${pkg.version} (+${options.siteUrl})`,
        },
        body: JSON.stringify({ query, variables }),
        credentials: "omit",
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
      }),
    );
    status = response.status;
    const redirected = response.type === "opaqueredirect" || (status >= 300 && status < 400);
    if (status === 403 || status === 429 || redirected) {
      response.body?.cancel().catch(() => {});
      return { kind: "blocked", status };
    }
    const { text, complete } = await readCapped(response, within);
    if (!complete) {
      // Too big to parse: a page that does not even start like JSON is a block page.
      return text.trimStart().startsWith("{")
        ? { kind: "failed", code: "invalid_reply", status }
        : { kind: "blocked", status };
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return { kind: "blocked", status };
    }
    if (!response.ok) return { kind: "failed", code: "http_error", status };
    return { kind: "json", body, status };
  } catch {
    const code = controller.signal.aborted ? "timeout" : "network_error";
    return { kind: "failed", code, status };
  } finally {
    clearTimeout(timer);
  }
}

/** Why a JSON reply did not pass its schema. */
function invalid(body: unknown, status: number): LeetCodeFailure {
  const errors = (body as { errors?: unknown } | null)?.errors;
  return { kind: "failed", code: errors == null ? "invalid_reply" : "graphql_errors", status };
}

export async function readPublicProfile(
  username: string,
  options: LeetCodeClientOptions,
): Promise<LeetCodeProfileResult> {
  const first = await post(options, PROFILE_QUERY, { username });
  if (first.kind !== "json") return first;
  // An unknown user can come as `errors` next to an explicit null: that is "not found".
  const data = (first.body as { data?: { matchedUser?: unknown } } | null)?.data;
  if (data?.matchedUser === null) return { kind: "not_found" };
  const profile = LeetCodeProfileReplySchema.safeParse(first.body);
  if (!profile.success) return invalid(first.body, first.status);

  const second = await post(options, RECENT_QUERY, {
    username,
    limit: LEETCODE.LEETCODE_RECENT_AC_LIMIT,
  });
  if (second.kind !== "json") return second;
  const recent = LeetCodeRecentReplySchema.safeParse(second.body);
  if (!recent.success) return invalid(second.body, second.status);

  return { kind: "ok", profile: profile.data, recent: recent.data };
}
