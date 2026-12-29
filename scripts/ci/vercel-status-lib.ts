/**
 * Pure part of the wait for Vercel's production deployment (ENV-12): reads the commit statuses that
 * Vercel's GitHub integration writes on a commit of `main`. `wait-for-vercel.ts` does the network.
 */

export interface CommitStatus {
  context: string;
  state: string;
}

/**
 * Vercel names the status "Vercel – <project>" while several projects are connected to the
 * repository and "Vercel" when there is only one. Another project's status never counts.
 */
export function deployContexts(project: string): readonly string[] {
  return [`Vercel – ${project}`, "Vercel"];
}

export type DeployState = "success" | "failed" | "waiting";

/** `statuses` is GitHub's list for one commit, newest first: only the newest of ours counts. */
export function deployState(statuses: readonly CommitStatus[], project: string): DeployState {
  const contexts = deployContexts(project);
  const newest = statuses.find((status) => contexts.includes(status.context));
  if (newest?.state === "success") return "success";
  if (newest?.state === "failure" || newest?.state === "error") return "failed";
  return "waiting";
}

/** The body of `GET /repos/{repo}/commits/{sha}/statuses`; null when it has another shape. */
export function parseStatuses(body: unknown): CommitStatus[] | null {
  if (!Array.isArray(body)) return null;
  const out: CommitStatus[] = [];
  for (const item of body as unknown[]) {
    if (typeof item !== "object" || item === null) return null;
    const { context, state } = item as Record<string, unknown>;
    if (typeof context !== "string" || typeof state !== "string") return null;
    out.push({ context, state });
  }
  return out;
}

/** What one read of GitHub gave. `denied` (401, 403, 404) does not get better by waiting. */
export type ReadResult = DeployState | "denied";

export type WaitResult = "deployed" | "superseded" | "failed" | "timeout" | "denied";

export interface WaitDeps {
  read: () => Promise<ReadResult>;
  /** True when `main` already has a newer commit: Vercel may drop the older build. */
  superseded: () => Promise<boolean>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export const DEPLOY_WAIT_MS = 600_000;
export const DEPLOY_POLL_MS = 15_000;

/**
 * Reads until Vercel has a result or the time is up. A missing or failed deployment is only a
 * problem while the commit is the newest one of `main`; the newer commit has its own run.
 */
export async function waitForDeploy(deps: WaitDeps): Promise<WaitResult> {
  const deadline = deps.now() + DEPLOY_WAIT_MS;
  for (;;) {
    const state = await deps.read();
    if (state === "success") return "deployed";
    if (state === "denied") return "denied";
    if (state === "failed") return (await deps.superseded()) ? "superseded" : "failed";
    if (deps.now() + DEPLOY_POLL_MS > deadline) {
      return (await deps.superseded()) ? "superseded" : "timeout";
    }
    await deps.sleep(DEPLOY_POLL_MS);
  }
}
