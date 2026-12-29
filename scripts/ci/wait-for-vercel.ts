/**
 * Waits until Vercel reports the production deployment of a commit of `main` (ENV-12), so the smoke
 * check tests the new version and not the previous one. Read-only; the job token only avoids
 * GitHub's anonymous rate limit. Usage: node scripts/ci/wait-for-vercel.ts
 * Variables: GITHUB_REPOSITORY, GITHUB_SHA, GH_TOKEN, VERCEL_PROJECT.
 */
import { setTimeout as sleep } from "node:timers/promises";
import {
  DEPLOY_WAIT_MS,
  deployState,
  parseStatuses,
  type ReadResult,
  type WaitResult,
  waitForDeploy,
} from "./vercel-status-lib.ts";

const {
  GITHUB_REPOSITORY: repo = "",
  GITHUB_SHA: sha = "",
  GH_TOKEN: token = "",
  VERCEL_PROJECT: project = "",
} = process.env;

const say = (line: string) => process.stdout.write(`${line}\n`);

function github(path: string): Promise<Response> {
  return fetch(`https://api.github.com/repos/${repo}/${path}`, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
}

/** One failed read (network, 5xx) is not a verdict: it counts as "waiting" until the time is up. */
async function read(): Promise<ReadResult> {
  try {
    const response = await github(`commits/${sha}/statuses?per_page=100`);
    if ([401, 403, 404].includes(response.status)) return "denied";
    const statuses = response.ok ? parseStatuses(await response.json()) : null;
    if (statuses) return deployState(statuses, project);
    say(`GitHub answered HTTP ${response.status}, trying again.`);
  } catch {
    say("GitHub could not be read, trying again.");
  }
  return "waiting";
}

/** An unreadable answer counts as "not superseded", so a real failure is never hidden. */
async function superseded(): Promise<boolean> {
  try {
    const response = await github("commits/main");
    const body: unknown = response.ok ? await response.json() : null;
    const head = (body as { sha?: unknown } | null)?.sha;
    return typeof head === "string" && head !== sha;
  } catch {
    return false;
  }
}

const PROBLEMS: Partial<Record<WaitResult, string>> = {
  failed: "Vercel could not deploy this commit. The site still serves the previous version.",
  timeout: `Vercel reported no finished deployment in ${DEPLOY_WAIT_MS / 60_000} minutes. Check the project in Vercel.`,
  denied:
    "GitHub refused to show the commit statuses. Check the job's `statuses: read` permission.",
};

if (!repo || !sha || !token || !project) {
  say("::error::GITHUB_REPOSITORY, GITHUB_SHA, GH_TOKEN and VERCEL_PROJECT are required.");
  process.exit(1);
}
const result = await waitForDeploy({ read, superseded, sleep: (ms) => sleep(ms), now: Date.now });
const problem = PROBLEMS[result];
if (problem) {
  say(`::error title=Vercel deployment::${problem}`);
  process.exit(1);
}
say(
  result === "superseded"
    ? "A newer commit is on main: not waiting for this one. Checking the live site as it is."
    : "Vercel finished the production deployment.",
);
