/**
 * RDS-50..56: the only two writes of the admin pages (ADM-04 amended). **Save changes** commits
 * the edited record file to the open record PR's head branch; **Stop this post** adds the label
 * `hold` to the record PR (open or merged, PST-36, T14). Both answer non-admins with 404 (ADM-02),
 * refuse other origins (SEC-08), take a small JSON body, re-read GitHub without cache before they
 * write (stale head → 409), and write exactly one thing: one file on the PR branch, or one label.
 * Never `main`, never a merge, never a comment (a comment by this login could pass for a review
 * approval, T13).
 *
 * `OPS_POSTS_WRITE_TOKEN` (RDS-51) is read here only, goes into the `Authorization` header of
 * these requests and nowhere else. One log line per request (RDS-55): action, stem, PR number,
 * result, new commit SHA. Never the token, the body, captions or an email.
 */
import "server-only";
import {
  applyPostEdits,
  closeTimeLabel,
  editedPlatforms,
  editsCloseAt,
  POST_EDIT_MAX_BYTES,
  PostEditRequestSchema,
  PostHoldRequestSchema,
  PostRecordSchema,
  validateRecord,
} from "@careeros/shared";
import { z } from "zod";
import { githubApiBase } from "@/lib/env";
import { json } from "@/lib/http/json";
import { GITHUB_API, LEDGER_REPO } from "./config";
import { githubHeaders, MAX_BLOB_BYTES } from "./github";
import type { PostEntry } from "./posts";
import { allOut } from "./posts-tab-view";

export type WriteAction = "save" | "hold";

export const STALE_MESSAGE = "This post changed on GitHub. Reload to see the new version.";
export const NOT_SET_UP_MESSAGE = "Editing is not set up";
export const MERGED_MESSAGE = "This post is merged. Change it on GitHub.";
export const HELD_MESSAGE = "This post is stopped (hold). Remove the label on GitHub to edit it.";
export const HOLD_DONE_MESSAGE = "Stopped (hold). Nothing goes out on any network.";
export const ALL_OUT_MESSAGE = "This post is already out on every network.";
export const NO_PR_MESSAGE =
  "Could not find this post's pull request. Add the hold label on GitHub.";

export const savedMessage = (close: string) =>
  `Saved. The checks and a new marketing review run before the merge at ${close}.`;
export const windowClosedMessage = (close: string) =>
  `Edits closed at ${close}, 2 hours before the post.`;

const STEM = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+){1,3}$/;
const RECORD_PATH = /^posts\/\d{4}\/(\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*)\.json$/;
const SHA = /^[0-9a-f]{40}$/;

export interface WriteDeps {
  /** ADM-02 on this request. */
  isAdmin: () => Promise<boolean>;
  /** `OPS_POSTS_WRITE_TOKEN`, or null when it is not set (RDS-51). */
  token: () => string | null;
  /** The site origin from configuration (SEC-08), never from the request. */
  siteOrigin: () => string;
  fetcher: (url: string, init: RequestInit) => Promise<Response>;
  now: () => Date;
  /** Records and states on `main` (ADM-21, cached reads), or null when unavailable. */
  mainPosts: () => Promise<readonly PostEntry[] | null>;
  /** One JSON line to the server log. */
  log: (line: string) => void;
  /** Drops the cached PR reads, so the page shows the new head. */
  revalidate: () => void;
}

interface Outcome {
  status: number;
  body: Record<string, unknown>;
  pr: number | null;
  commit: string | null;
}

const done = (
  status: number,
  body: Record<string, unknown>,
  pr: number | null = null,
  commit: string | null = null,
): Outcome => ({ status, body, pr, commit });
const refuse = (status: number, error: string, message: string, pr: number | null = null) =>
  done(status, { error, message }, pr);

/** RDS-55: action, stem, PR, result, commit. The stem is logged only when it is well formed. */
export function logLine(
  action: WriteAction,
  stem: string,
  outcome: Pick<Outcome, "status" | "pr" | "commit">,
): string {
  return JSON.stringify({
    level: outcome.status < 400 ? "info" : "warn",
    event: "admin.post.write",
    action,
    stem: STEM.test(stem) ? stem : null,
    pr: outcome.pr,
    result: outcome.status < 400 ? "ok" : outcome.status,
    commit: outcome.commit,
  });
}

/** SEC-08 and RDS-52 (2): the configured origin, and a same-origin fetch by the browser. */
export function isSameOriginWrite(request: Request, siteOrigin: string): boolean {
  return (
    request.headers.get("origin") === siteOrigin &&
    request.headers.get("sec-fetch-site") === "same-origin"
  );
}

/** RDS-52 (2): JSON only, at most POST_EDIT_MAX_BYTES. */
async function readBody(request: Request): Promise<{ ok: true; value: unknown } | Outcome> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json(\s*;|$)/i.test(type))
    return refuse(415, "JSON_ONLY", "The request must be JSON.");
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > POST_EDIT_MAX_BYTES) return refuse(413, "TOO_LARGE", "The request is too large.");
  const text = await request.text().catch(() => null);
  if (text === null) return refuse(400, "BAD_REQUEST", "The request could not be read.");
  if (Buffer.byteLength(text) > POST_EDIT_MAX_BYTES)
    return refuse(413, "TOO_LARGE", "The request is too large.");
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return refuse(400, "BAD_REQUEST", "The request is not valid JSON.");
  }
}

// --- GitHub ---------------------------------------------------------------------------------------

interface Gh {
  get: (path: string, accept?: string) => Promise<Response | null>;
  send: (method: "PUT" | "POST", path: string, body: unknown) => Promise<Response | null>;
}

function github(deps: WriteDeps, token: string): Gh {
  const base = `${githubApiBase(GITHUB_API)}/repos/${LEDGER_REPO}/`;
  const call = async (path: string, init: RequestInit) => {
    try {
      // No cache: a write must see GitHub as it is now (RDS-52 (4)).
      return await deps.fetcher(`${base}${path}`, { ...init, cache: "no-store" });
    } catch {
      return null;
    }
  };
  return {
    get: (path, accept = "application/vnd.github+json") =>
      call(path, { headers: githubHeaders(token, accept) }),
    send: (method, path, body) =>
      call(path, {
        method,
        headers: {
          ...githubHeaders(token, "application/vnd.github+json"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }),
  };
}

const PullSchema = z.object({
  number: z.number().int(),
  state: z.string(),
  title: z.string(),
  merged_at: z.string().nullable(),
  labels: z.array(z.object({ name: z.string() })),
  merge_commit_sha: z.string().nullable().optional(),
  head: z.object({
    sha: z.string().regex(SHA),
    ref: z.string().min(1),
    repo: z.object({ full_name: z.string() }).nullable(),
  }),
  base: z.object({ ref: z.string() }),
});
type Pull = z.infer<typeof PullSchema>;
const PullListSchema = z.array(PullSchema);
const FilesSchema = z.array(
  z.object({ filename: z.string(), status: z.string(), sha: z.string().regex(SHA) }),
);
const PutSchema = z.object({
  content: z.object({ sha: z.string().regex(SHA) }),
  commit: z.object({ sha: z.string().regex(SHA) }),
});

const githubFailed = (res: Response | null, pr: number | null) =>
  refuse(
    502,
    "GITHUB",
    res === null ? "GitHub did not answer." : `GitHub answered HTTP ${res.status}.`,
    pr,
  );

async function parsed<T>(res: Response, schema: z.ZodType<T>): Promise<T | null> {
  const out = schema.safeParse(await res.json().catch(() => null));
  return out.success ? out.data : null;
}

/** A record PR of this repository, from a branch that is not `main` into `main` ("never main"). */
const isRecordPull = (pull: Pull) =>
  pull.title.startsWith("post:") &&
  pull.head.repo?.full_name === LEDGER_REPO &&
  pull.base.ref === "main" &&
  pull.head.ref !== "main";

/** The one record file of the PR, when it is this stem's record; else an outcome to answer. */
async function recordFile(
  gh: Gh,
  pr: number,
  stem: string,
): Promise<{ path: string; blobSha: string } | Outcome> {
  const res = await gh.get(`pulls/${pr}/files?per_page=100`);
  if (!res?.ok) return githubFailed(res, pr);
  const files = await parsed(res, FilesSchema);
  const only = files?.length === 1 ? files[0] : undefined;
  const match = only ? RECORD_PATH.exec(only.filename) : null;
  if (
    !only ||
    !match ||
    match[1] !== stem ||
    (only.status !== "added" && only.status !== "modified")
  )
    return refuse(409, "NOT_RECORD_PR", "This pull request does not hold this post's record.", pr);
  return { path: only.filename, blobSha: only.sha };
}

// --- Save -----------------------------------------------------------------------------------------

async function save(deps: WriteDeps, token: string, stem: string, raw: unknown): Promise<Outcome> {
  const body = PostEditRequestSchema.safeParse(raw);
  if (!body.success)
    return refuse(400, "BAD_REQUEST", "The request has unknown or invalid fields.");
  const { pr, headSha, blobSha, platforms } = body.data;
  if (editedPlatforms(platforms).length === 0)
    return done(200, { ok: true, unchanged: true, message: "No changes to save." }, pr);
  const gh = github(deps, token);

  // (4) The PR as it is now: open, a record PR of this repository, the head the editor loaded.
  const pullRes = await gh.get(`pulls/${pr}`);
  if (pullRes?.status === 404) return refuse(409, "NO_PR", STALE_MESSAGE, pr);
  if (!pullRes?.ok) return githubFailed(pullRes, pr);
  const pull = await parsed(pullRes, PullSchema);
  if (!pull || !isRecordPull(pull))
    return refuse(409, "NOT_RECORD_PR", "This pull request does not hold this post's record.", pr);
  if (pull.state !== "open") return refuse(409, "MERGED", MERGED_MESSAGE, pr);
  if (pull.head.sha !== headSha) return refuse(409, "STALE", STALE_MESSAGE, pr);
  if (pull.labels.some((l) => l.name === "hold")) return refuse(409, "HELD", HELD_MESSAGE, pr);

  const file = await recordFile(gh, pr, stem);
  if ("status" in file) return file;
  if (file.blobSha !== blobSha) return refuse(409, "STALE", STALE_MESSAGE, pr);

  const textRes = await gh.get(
    `contents/${file.path}?ref=${headSha}`,
    "application/vnd.github.raw+json",
  );
  if (!textRes?.ok) return githubFailed(textRes, pr);
  const text = await textRes.text();
  let current: unknown;
  try {
    current = Buffer.byteLength(text) > MAX_BLOB_BYTES ? null : JSON.parse(text);
  } catch {
    current = null;
  }
  const head = PostRecordSchema.safeParse(current);
  if (!head.success)
    return done(
      422,
      { error: "INVALID", message: "The record on GitHub is not valid.", failures: ["schema"] },
      pr,
    );

  // RDS-50: edits close at the auto-merge time.
  const close = closeTimeLabel(head.data.date, head.data.time);
  if (deps.now().getTime() >= editsCloseAt(head.data.date, head.data.time).getTime())
    return refuse(409, "CLOSED", windowClosedMessage(close), pr);

  // (5) The new record, checked like the PR check does it (no asset checks: they need ffprobe).
  const applied = applyPostEdits(current, platforms);
  if (!applied.ok)
    return done(
      422,
      { error: "INVALID", message: "These edits are not valid.", failures: applied.failures },
      pr,
    );
  const others = ((await deps.mainPosts()) ?? []).filter((p) => p.stem !== stem);
  const failures = validateRecord(applied.record, {
    path: file.path,
    existingSlugs: others.map((p) => p.record.slug),
    existingDates: others.map((p) => p.record.date),
    now: deps.now(),
    baseTime: head.data.time,
  });
  if (failures.length > 0)
    return done(
      422,
      {
        error: "INVALID",
        message: "These edits are not valid.",
        failures: failures.map((f) => (f.platform ? `${f.code} (${f.platform})` : f.code)),
      },
      pr,
    );

  const next = `${JSON.stringify(applied.record, null, 2)}\n`;
  if (JSON.stringify(applied.record) === JSON.stringify(current))
    return done(200, { ok: true, unchanged: true, message: "No changes to save." }, pr);

  // (6) One file on the PR head branch; `sha` = the loaded blob, so a race fails on GitHub too.
  const put = await gh.send("PUT", `contents/${file.path}`, {
    message: `post: edit ${stem} from admin`,
    content: Buffer.from(next, "utf8").toString("base64"),
    sha: blobSha,
    branch: pull.head.ref,
  });
  // 409: the blob SHA no longer matches (someone pushed). A 422 is another error: shown as such.
  if (put?.status === 409) return refuse(409, "STALE", STALE_MESSAGE, pr);
  if (!put?.ok) return githubFailed(put, pr);
  const written = await parsed(put, PutSchema);
  deps.revalidate();
  return done(
    200,
    {
      ok: true,
      message: savedMessage(close),
      headSha: written?.commit.sha ?? null,
      blobSha: written?.content.sha ?? null,
    },
    pr,
    written?.commit.sha ?? null,
  );
}

// --- Hold -----------------------------------------------------------------------------------------

async function hold(deps: WriteDeps, token: string, stem: string, raw: unknown): Promise<Outcome> {
  const body = PostHoldRequestSchema.safeParse(raw);
  if (!body.success)
    return refuse(400, "BAD_REQUEST", "The request has unknown or invalid fields.");
  const gh = github(deps, token);

  let pull: Pull | null;
  if (body.data.pr !== null) {
    const res = await gh.get(`pulls/${body.data.pr}`);
    if (res?.status === 404) return refuse(409, "NO_PR", NO_PR_MESSAGE, body.data.pr);
    if (!res?.ok) return githubFailed(res, body.data.pr);
    pull = await parsed(res, PullSchema);
    if (pull?.state === "open" && pull.head.sha !== body.data.headSha)
      return refuse(409, "STALE", STALE_MESSAGE, body.data.pr);
  } else {
    // A merged post: the PR the scheduler reads for `hold` (T14, scripts/posts/approval.ts): the
    // merged PR of the record's last commit on `main`.
    const path = `posts/${stem.slice(0, 4)}/${stem}.json`;
    const commits = await gh.get(`commits?path=${encodeURIComponent(path)}&sha=main&per_page=1`);
    if (!commits?.ok) return githubFailed(commits, null);
    const last = (await parsed(commits, z.array(z.object({ sha: z.string().regex(SHA) }))))?.[0];
    if (!last) return refuse(409, "NO_PR", NO_PR_MESSAGE);
    const res = await gh.get(`commits/${last.sha}/pulls`);
    if (!res?.ok) return githubFailed(res, null);
    pull =
      ((await parsed(res, PullListSchema)) ?? []).find(
        (p) => p.merged_at !== null && p.merge_commit_sha === last.sha,
      ) ?? null;
    if (pull === null) return refuse(409, "NO_PR", NO_PR_MESSAGE);
  }
  const pr = pull?.number ?? body.data.pr;
  if (!pull || !isRecordPull(pull))
    return refuse(409, "NOT_RECORD_PR", "This pull request does not hold this post's record.", pr);
  if (pull.state !== "open" && pull.merged_at === null)
    return refuse(409, "CLOSED", "This pull request was closed without a merge.", pr);

  if (body.data.pr !== null) {
    const file = await recordFile(gh, pull.number, stem);
    if ("status" in file) return file;
  }

  const entry = ((await deps.mainPosts()) ?? []).find((p) => p.stem === stem);
  if (entry && allOut(entry)) return refuse(409, "ALL_OUT", ALL_OUT_MESSAGE, pull.number);
  if (pull.labels.some((l) => l.name === "hold"))
    return done(200, { ok: true, message: HOLD_DONE_MESSAGE }, pull.number);

  const res = await gh.send("POST", `issues/${pull.number}/labels`, { labels: ["hold"] });
  if (!res?.ok) return githubFailed(res, pull.number);
  deps.revalidate();
  return done(200, { ok: true, message: HOLD_DONE_MESSAGE }, pull.number);
}

// --- Route entry ----------------------------------------------------------------------------------

/**
 * Both routes: guard (404), origin (403), stem, token (503 "Editing is not set up"), body, then the
 * action. Exactly one log line per request, whatever the result.
 */
export async function handleWrite(
  action: WriteAction,
  request: Request,
  stem: string,
  deps: WriteDeps,
): Promise<Response> {
  const outcome = await run(action, request, stem, deps).catch(
    (): Outcome => refuse(500, "INTERNAL", "Something went wrong."),
  );
  deps.log(logLine(action, stem, outcome));
  // A 404 is the plain not-found answer: nothing tells a non-admin that this path exists.
  if (outcome.status === 404) return new Response("Not Found", { status: 404 });
  return json(outcome.body, outcome.status);
}

async function run(
  action: WriteAction,
  request: Request,
  stem: string,
  deps: WriteDeps,
): Promise<Outcome> {
  let admin = false;
  try {
    admin = await deps.isAdmin();
  } catch {
    admin = false;
  }
  if (!admin) return done(404, {});
  if (!isSameOriginWrite(request, deps.siteOrigin()))
    return refuse(403, "FORBIDDEN", "Refused: not sent from this site.");
  if (!STEM.test(stem)) return done(404, {});
  const token = deps.token();
  if (token === null) return refuse(503, "NOT_SET_UP", NOT_SET_UP_MESSAGE);
  const body = await readBody(request);
  if (!("ok" in body)) return body;
  return action === "save"
    ? save(deps, token, stem, body.value)
    : hold(deps, token, stem, body.value);
}
