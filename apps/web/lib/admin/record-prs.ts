/**
 * RDS-41: reads the open record pull requests of the ops repository: title starts with `post:`,
 * one file changed under `posts/YYYY/`. Per PR: the record at the head commit, the labels (`hold`),
 * the newest `posts/check` status of the head SHA, whether the owner approved this head SHA after
 * the successful check (PST-37, T13: the same pure rule as the auto-merge workflow), and when the
 * PR was opened. Same token, headers and cache rules as the other admin reads (ADM-08, ADM-16).
 * A PR that cannot be read, or whose record is invalid, is listed by name in `invalid` (HTTP status
 * only, never the token) and skipped; the other PRs still show. Read only (ADM-04).
 */
import "server-only";
import { CHECK_CONTEXT, isApprovalComment, REVIEW_MARKER } from "@careeros/shared";
import { z } from "zod";
import { githubApiBase, opsLedgerToken } from "@/lib/env";
import { GITHUB_API, GITHUB_CACHE_S, LEDGER_REPO } from "./config";
import {
  type CachedRequestInit,
  type GithubRequest,
  githubHeaders,
  MAX_BLOB_BYTES,
} from "./github";
import { BLOB_CONCURRENCY, mapLimit } from "./ledger";
import { type PostEntry, parsePostFiles } from "./posts";

/** The repository owner's login, taken from the repository name (the approver of T13). */
export const OPS_OWNER = LEDGER_REPO.split("/")[0] ?? "";

/**
 * ADM-16 budget: each record PR costs 3 requests per GITHUB_CACHE_S (files, statuses, comments)
 * plus one record read cached for good; the listing costs 1. At most this many PRs are read.
 */
export const MAX_RECORD_PRS = 10;

/** The newest `posts/check` status of the head commit. */
export type CheckState = "success" | "pending" | "failure" | "error" | "missing";

export interface RecordPr {
  number: number;
  /** `YYYY-MM-DD-slug`. */
  stem: string;
  path: string;
  headSha: string;
  /** Blob SHA of the record file at the head commit (RDS-52: the Contents API needs it to write). */
  blobSha: string;
  /** ISO time the PR was opened. */
  openedAt: string;
  /** Link to the PR on GitHub. */
  url: string;
  /** The `hold` label is on the PR. */
  held: boolean;
  check: CheckState;
  /** The owner approved this head SHA after the successful check (T13). */
  approved: boolean;
  /** An approval exists for an earlier head SHA only: an edit made it stale (RDS-53, PST-37). */
  approvedEarlier: boolean;
  /** The record read at the head commit, as an entry with no pipeline state. */
  entry: PostEntry;
}

export type RecordPrsLoad =
  | { status: "ok"; prs: RecordPr[]; invalid: string[] }
  | { status: "unavailable"; httpStatus: number | null; reason?: "unreadable" };

type Fetcher = (url: string, init: CachedRequestInit) => Promise<Response>;
type Fail = { ok: false; httpStatus: number | null };
type Ok<T> = { ok: true; value: T };

const RECORD_PATH = /^posts\/(\d{4}\/\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.json)$/;
const SHA = /^[0-9a-f]{40}$/;
const TITLE_PREFIX = "post:";

const PullsSchema = z.array(
  z.object({
    number: z.number().int(),
    title: z.string(),
    html_url: z.string(),
    created_at: z.string(),
    labels: z.array(z.object({ name: z.string() })),
    head: z.object({ sha: z.string().regex(SHA) }),
  }),
);
const FilesSchema = z.array(
  z.object({ filename: z.string(), status: z.string(), sha: z.string().regex(SHA) }),
);
const StatusesSchema = z.array(
  z.object({ context: z.string(), state: z.string(), created_at: z.string() }),
);
const CommentsSchema = z.array(
  z.object({
    body: z.string().nullable(),
    created_at: z.string(),
    user: z.object({ login: z.string() }).nullable(),
  }),
);

const get = (
  token: string,
  path: string,
  tag: string,
  revalidate: number | false = GITHUB_CACHE_S,
  accept = "application/vnd.github+json",
): GithubRequest => ({
  url: `${githubApiBase(GITHUB_API)}/repos/${LEDGER_REPO}/${path}`,
  init: {
    headers: githubHeaders(token, accept),
    cache: "force-cache",
    next: { revalidate, tags: [tag] },
  },
});

export const openPullsRequest = (token: string) =>
  get(token, "pulls?state=open&per_page=100", "record-prs");
export const pullFilesRequest = (token: string, n: number) =>
  get(token, `pulls/${n}/files?per_page=100`, "record-pr-files");
/** The record at one commit never changes: cached for good, like a blob. */
export const recordAtRequest = (token: string, path: string, sha: string) =>
  get(
    token,
    `contents/${path}?ref=${sha}`,
    "record-pr-blob",
    false,
    "application/vnd.github.raw+json",
  );
export const statusesRequest = (token: string, sha: string) =>
  get(token, `commits/${sha}/statuses?per_page=100`, "record-pr-status");
export const commentsRequest = (token: string, n: number) =>
  get(token, `issues/${n}/comments?per_page=100`, "record-pr-comments");

async function fetchJson<T>(
  req: GithubRequest,
  schema: z.ZodType<T>,
  fetcher: Fetcher,
): Promise<Ok<T> | (Fail & { reason?: "unreadable" })> {
  let res: Response;
  try {
    res = await fetcher(req.url, req.init);
  } catch {
    return { ok: false, httpStatus: null };
  }
  if (!res.ok) return { ok: false, httpStatus: res.status };
  const parsed = schema.safeParse(await res.json().catch(() => null));
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, httpStatus: null, reason: "unreadable" };
}

async function fetchText(req: GithubRequest, fetcher: Fetcher): Promise<Ok<string> | Fail> {
  try {
    const res = await fetcher(req.url, req.init);
    if (!res.ok) return { ok: false, httpStatus: res.status };
    const text = await res.text();
    // Over the size cap: empty text, so the record is named as invalid, never parsed.
    return { ok: true, value: Buffer.byteLength(text) > MAX_BLOB_BYTES ? "" : text };
  } catch {
    return { ok: false, httpStatus: null };
  }
}

/** Pure: the newest `posts/check` status (by time) of the head commit. */
export function latestCheckState(
  statuses: readonly { context: string; state: string; created_at: string }[],
): { state: CheckState; at: number | null } {
  const newest = statuses
    .filter((s) => s.context === CHECK_CONTEXT)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (!newest) return { state: "missing", at: null };
  const known = ["success", "pending", "failure", "error"] as const;
  const state = known.find((k) => k === newest.state) ?? "error";
  return { state, at: Date.parse(newest.created_at) };
}

/** Pure: T13. An approval counts only after the successful check of this head SHA. */
export function isApproved(
  comments: readonly { body: string | null; created_at: string; user: { login: string } | null }[],
  headSha: string,
  check: { state: CheckState; at: number | null },
  ownerLogin: string,
): boolean {
  if (check.state !== "success" || check.at === null) return false;
  const checkAt = check.at;
  return comments.some(
    (c) =>
      c.user !== null &&
      isApprovalComment({ body: c.body ?? "", login: c.user.login }, headSha, ownerLogin) &&
      Date.parse(c.created_at) > checkAt,
  );
}

/** Pure: RDS-53. The owner approved some head SHA of this PR, so a missing approval is a re-review. */
export function hasAnyApproval(
  comments: readonly { body: string | null; user: { login: string } | null }[],
  ownerLogin: string,
): boolean {
  return comments.some(
    (c) =>
      c.user?.login === ownerLogin && (c.body ?? "").split(/\r?\n/, 1)[0]?.trim() === REVIEW_MARKER,
  );
}

type Pull = z.infer<typeof PullsSchema>[number];
type One = { kind: "pr"; pr: RecordPr } | { kind: "invalid"; name: string } | { kind: "skip" };

async function readOne(token: string, pull: Pull, fetcher: Fetcher): Promise<One> {
  const failed = (f: Fail): One => ({
    kind: "invalid",
    name: `PR #${pull.number} (${f.httpStatus === null ? "unreadable" : `HTTP ${f.httpStatus}`})`,
  });
  const files = await fetchJson(pullFilesRequest(token, pull.number), FilesSchema, fetcher);
  if (!files.ok) return failed(files);
  const only = files.value.length === 1 ? files.value[0] : undefined;
  const match = only ? RECORD_PATH.exec(only.filename) : null;
  if (!only || !match || (only.status !== "added" && only.status !== "modified"))
    return { kind: "skip" };
  const path = only.filename;

  const [text, statuses, comments] = await Promise.all([
    fetchText(recordAtRequest(token, path, pull.head.sha), fetcher),
    fetchJson(statusesRequest(token, pull.head.sha), StatusesSchema, fetcher),
    fetchJson(commentsRequest(token, pull.number), CommentsSchema, fetcher),
  ]);
  if (!text.ok) return failed(text);
  if (!statuses.ok) return failed(statuses);
  if (!comments.ok) return failed(comments);

  const parsed = parsePostFiles([{ name: match[1] ?? "", text: text.value }], []);
  const entry = parsed.posts[0];
  if (!entry) return { kind: "invalid", name: `PR #${pull.number} ${path}` };

  const check = latestCheckState(statuses.value);
  const approved = isApproved(comments.value, pull.head.sha, check, OPS_OWNER);
  return {
    kind: "pr",
    pr: {
      number: pull.number,
      stem: entry.stem,
      path,
      headSha: pull.head.sha,
      blobSha: only.sha,
      openedAt: pull.created_at,
      url: pull.html_url,
      held: pull.labels.some((l) => l.name === "hold"),
      check: check.state,
      approved,
      approvedEarlier: !approved && hasAnyApproval(comments.value, OPS_OWNER),
      entry,
    },
  };
}

interface Deps {
  token?: string | null;
  fetcher?: Fetcher;
}

export async function loadRecordPrs(deps: Deps = {}): Promise<RecordPrsLoad> {
  const token = deps.token === undefined ? opsLedgerToken() : deps.token;
  if (!token) return { status: "unavailable", httpStatus: null };
  const fetcher = deps.fetcher ?? fetch;

  const listing = await fetchJson(openPullsRequest(token), PullsSchema, fetcher);
  if (!listing.ok) {
    return {
      status: "unavailable",
      httpStatus: listing.httpStatus,
      ...("reason" in listing && listing.reason ? { reason: listing.reason } : {}),
    };
  }
  // ADM-16: newest first, at most MAX_RECORD_PRS read; the rest are named, not read.
  const candidates = listing.value
    .filter((p) => p.title.startsWith(TITLE_PREFIX))
    .sort((a, b) => b.number - a.number);
  const read = candidates.slice(0, MAX_RECORD_PRS);
  const results = await mapLimit(read, BLOB_CONCURRENCY, (p) => readOne(token, p, fetcher));

  const prs: RecordPr[] = [];
  const invalid: string[] = candidates
    .slice(MAX_RECORD_PRS)
    .map((p) => `PR #${p.number} (not read: more than ${MAX_RECORD_PRS} open record PRs)`);
  for (const r of results) {
    if (r.kind === "pr") prs.push(r.pr);
    else if (r.kind === "invalid") invalid.push(r.name);
  }
  return { status: "ok", prs, invalid: invalid.sort() };
}
