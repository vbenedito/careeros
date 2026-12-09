/**
 * ADM-18, RDS-31 (4): GitHub REST reads of the last completed run of six workflows of the PUBLIC
 * repository and four posts workflows of OPS_REPO, from the server only, with the same token as
 * the ledger (ADM-08; Actions: read on `careeros-ops`). Read-only GET requests, each cached
 * `GITHUB_CACHE_S`. For the public repository a 403 with the token falls back to the same read
 * without it (ADM-16); the ops repository is private, so an ops 403 stays that row's error.
 * Only `status`, `conclusion` and `updated_at` are kept (ADM-07). One failing workflow fails its
 * own row only (ADM-17). The token goes into the `Authorization` header only: never logged,
 * never returned.
 */
import "server-only";
import { z } from "zod";
import { githubApiBase, opsLedgerToken } from "@/lib/env";
import { GITHUB_API, GITHUB_CACHE_S, LEDGER_REPO, PUBLIC_REPO } from "./config";
import type { CachedRequestInit, GithubRequest } from "./github";
import { githubHeaders } from "./github";
import {
  BACKUP_FILE,
  type HealthInput,
  WORKFLOWS,
  type WorkflowRepo,
  type WorkflowResult,
  type WorkflowRun,
  type WorkflowSpec,
} from "./health-view";

type RunStatus = "completed" | "success";

/** The workflow to read: its file, repository and whether only `main` counts. */
export type RunTarget = Pick<WorkflowSpec, "file" | "repo" | "mainOnly">;

const REPOS: Record<WorkflowRepo, string> = { public: PUBLIC_REPO, ops: LEDGER_REPO };

/**
 * The newest run with this `status` filter (`success` is a conclusion filter), on `main` unless
 * the workflow runs on pull requests (their runs are on the PR branches).
 */
export function runsRequest(
  token: string | null,
  target: RunTarget,
  status: RunStatus,
): GithubRequest {
  const headers =
    token === null
      ? { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }
      : githubHeaders(token, "application/vnd.github+json");
  return {
    url: `${githubApiBase(GITHUB_API)}/repos/${REPOS[target.repo]}/actions/workflows/${target.file}/runs?${target.mainOnly ? "branch=main&" : ""}status=${status}&per_page=1`,
    init: {
      headers,
      cache: "force-cache",
      next: { revalidate: GITHUB_CACHE_S, tags: ["workflow-runs"] },
    },
  };
}

const RunsSchema = z.object({
  workflow_runs: z.array(
    z.object({
      status: z.string(),
      conclusion: z.string().nullable(),
      updated_at: z.iso.datetime(),
    }),
  ),
});

type Fetcher = (url: string, init: CachedRequestInit) => Promise<Response>;
type Read = { ok: true; run: WorkflowRun | null } | { ok: false; httpStatus: number | null };

async function readOnce(
  token: string | null,
  target: RunTarget,
  status: RunStatus,
  fetcher: Fetcher,
): Promise<Read> {
  const { url, init } = runsRequest(token, target, status);
  try {
    const res = await fetcher(url, init);
    if (!res.ok) return { ok: false, httpStatus: res.status };
    const parsed = RunsSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) return { ok: false, httpStatus: null };
    const first = parsed.data.workflow_runs[0];
    return {
      ok: true,
      run: first
        ? { status: first.status, conclusion: first.conclusion, updatedAt: first.updated_at }
        : null,
    };
  } catch {
    return { ok: false, httpStatus: null };
  }
}

/**
 * With the token; for the public repository, on 403 once more without it (ADM-08, ADM-16). The
 * ops repository is private: an unauthenticated read could only fail, so it is not sent.
 */
export async function readRun(
  token: string,
  target: RunTarget,
  status: RunStatus,
  fetcher: Fetcher = fetch,
): Promise<Read> {
  const first = await readOnce(token, target, status, fetcher);
  if (first.ok || first.httpStatus !== 403 || target.repo !== "public") return first;
  return readOnce(null, target, status, fetcher);
}

interface Deps {
  token?: string | null;
  fetcher?: Fetcher;
}

export type WorkflowsLoad = { status: "ok"; inputs: HealthInput[] } | { status: "unavailable" };

/**
 * Eleven requests: the newest completed run of the ten workflows, and the backup's newest
 * successful run (ADM-16).
 */
export async function loadWorkflows(deps: Deps = {}): Promise<WorkflowsLoad> {
  const token = deps.token === undefined ? opsLedgerToken() : deps.token;
  if (!token) return { status: "unavailable" };
  const fetcher = deps.fetcher ?? fetch;
  const inputs = await Promise.all(
    WORKFLOWS.map(async (spec): Promise<HealthInput> => {
      const { file } = spec;
      const [latest, good] = await Promise.all([
        readRun(token, spec, "completed", fetcher),
        file === BACKUP_FILE ? readRun(token, spec, "success", fetcher) : Promise.resolve(null),
      ]);
      const result: WorkflowResult = latest.ok
        ? { ok: true, run: latest.run, ...(good?.ok ? { lastGood: good.run } : {}) }
        : latest;
      return { file, result };
    }),
  );
  return { status: "ok", inputs };
}
