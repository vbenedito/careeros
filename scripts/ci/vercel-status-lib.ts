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
