/**
 * Waits until Vercel reports the production deployment of a commit of `main` (ENV-12), so the smoke
 * check tests the new version and not the previous one. Read-only; the job token only avoids
 * GitHub's anonymous rate limit. Usage: node scripts/ci/wait-for-vercel.ts
 * Variables: GITHUB_REPOSITORY, GITHUB_SHA, GH_TOKEN, VERCEL_PROJECT; optional DEPLOY_WAIT_S
 * (default 600) and DEPLOY_POLL_S (default 15).
 */
import { setTimeout as sleep } from "node:timers/promises";
import { type DeployState, deployState, parseStatuses } from "./vercel-status-lib.ts";

const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GH_TOKEN: token } = process.env;
const project = process.env.VERCEL_PROJECT;
const waitMs = Number(process.env.DEPLOY_WAIT_S ?? 600) * 1000;
const pollMs = Number(process.env.DEPLOY_POLL_S ?? 15) * 1000;

function fail(message: string): never {
  console.error(`::error title=Vercel deployment::${message}`);
  process.exit(1);
}

if (!repo || !sha || !token || !project) {
  fail("GITHUB_REPOSITORY, GITHUB_SHA, GH_TOKEN and VERCEL_PROJECT are required.");
}

/** One failed read (network, 5xx) is not a verdict: it counts as "waiting" until the time is up. */
async function read(): Promise<DeployState> {
  try {
    const response = await fetch(
      `https://api.github.com/repos/${repo}/commits/${sha}/statuses?per_page=100`,
      {
        headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      },
    );
    const statuses = response.ok ? parseStatuses(await response.json()) : null;
    if (statuses) return deployState(statuses, project as string);
    process.stdout.write(`GitHub answered HTTP ${response.status}, trying again.\n`);
  } catch {
    process.stdout.write("GitHub could not be read, trying again.\n");
  }
  return "waiting";
}

const deadline = Date.now() + waitMs;
for (;;) {
  const state = await read();
  if (state === "success") break;
  if (state === "failed") {
    fail("Vercel could not deploy this commit. The site still serves the previous version.");
  }
  if (Date.now() + pollMs > deadline) {
    fail(`Vercel reported no finished deployment in ${waitMs / 1000} s. Check the project.`);
  }
  await sleep(pollMs);
}
process.stdout.write("Vercel finished the production deployment.\n");
