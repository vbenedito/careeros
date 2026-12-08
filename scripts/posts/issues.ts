/**
 * PST-24, PST-25: alerts, reminders and warnings are GitHub issues. One open issue per stem,
 * platform and kind: a rerun updates it. The body holds only post text, times, the next step;
 * never a token, a signed URL or an API response body.
 */
import {
  type PostPlatform,
  type PostRecord,
  recordStem,
  slotInstant,
} from "../../packages/shared/src/posts.ts";
import type { GitHubApi, IssueInfo } from "./github.ts";
import { errorInfo } from "./mask.ts";

export type IssueKind =
  | "post-alert"
  | "post-reminder"
  | "token-expiry"
  | "post-metrics"
  | "ops-security";

const KIND_TITLE: Record<IssueKind, string> = {
  "post-alert": "Post alert",
  "post-reminder": "Post reminder",
  "token-expiry": "Token expiry",
  "post-metrics": "Post metrics",
  "ops-security": "Ops security",
};

export const issueTitle = (kind: IssueKind, stem: string, platform: PostPlatform | "all"): string =>
  `${KIND_TITLE[kind]}: ${stem} (${platform})`;

/** "Tue 2026-12-01 19:00 São Paulo (22:00 UTC)". */
export function describeSlot(record: Pick<PostRecord, "date" | "time" | "timezone">): string {
  const instant = slotInstant(record.date, record.time, record.timezone);
  const day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(
    new Date(`${record.date}T12:00:00Z`),
  );
  const utc = instant.toISOString().slice(11, 16);
  return `${day} ${record.date} ${record.time} São Paulo (${utc} UTC)`;
}

/** The issue for this stem, platform and kind, or null. */
export async function findOpenIssue(
  gh: GitHubApi,
  kind: IssueKind,
  stem: string,
  platform: PostPlatform | "all",
): Promise<IssueInfo | null> {
  const title = issueTitle(kind, stem, platform);
  const issues = await gh.listOpenIssues();
  return issues.find((i) => i.title === title && i.labels.includes(kind)) ?? null;
}

/** Creates the issue or updates the open one; returns its number. */
export async function upsertIssue(
  gh: GitHubApi,
  input: { kind: IssueKind; stem: string; platform: PostPlatform | "all"; body: string },
): Promise<number> {
  const existing = await findOpenIssue(gh, input.kind, input.stem, input.platform);
  if (existing) {
    if (existing.body !== input.body) await gh.updateIssue(existing.number, { body: input.body });
    return existing.number;
  }
  const created = await gh.createIssue({
    title: issueTitle(input.kind, input.stem, input.platform),
    body: input.body,
    labels: [input.kind],
  });
  return created.number;
}

/** T18, PST-24: the one title of a record that was not merged at post time (any run may open it). */
export const notMergedTitle = (stem: string): string => `${stem}: record not merged at post time`;

/** The notice that a record is on hold shortly before the post time (T18). */
export const heldNoticeTitle = (stem: string): string => `${stem}: record on hold before post time`;

export interface EnsureIssue {
  title: string;
  labels: string[];
  body: string;
  /**
   * True: an issue that was opened before counts, also when it is closed now, so a step that
   * must alert "once" does not open it again after the product owner closed it.
   */
  once?: boolean;
}

/** One issue per title: update the open one, else create it. Returns its number and whether it is new. */
export async function ensureIssue(
  gh: GitHubApi,
  input: EnsureIssue,
): Promise<{ number: number; created: boolean }> {
  const label = input.labels[0] ?? "";
  const existing = input.once
    ? await gh.findIssueByTitle(input.title, label)
    : ((await gh.listOpenIssues()).find(
        (i) => i.title === input.title && i.labels.includes(label),
      ) ?? null);
  if (existing) {
    if (existing.state === "open" && existing.body !== input.body && !input.once) {
      await gh.updateIssue(existing.number, { body: input.body });
    }
    return { number: existing.number, created: false };
  }
  const created = await gh.createIssue({
    title: input.title,
    body: input.body,
    labels: input.labels,
  });
  return { number: created.number, created: true };
}

export interface AlertBody {
  record: Pick<PostRecord, "date" | "time" | "timezone" | "slug">;
  platform: PostPlatform | "all";
  what: string;
  httpStatus?: number | null;
  code?: string | null;
  attempts?: number;
  maxAttempts?: number;
  next: string;
  /** Texts to copy when the post has to be made by hand. */
  texts?: string;
}

/** Plain, fixed text: no response body, no URL, no token. */
export function alertBody(input: AlertBody): string {
  const lines = [
    `Post: ${input.record.date}-${input.record.slug}`,
    `Platform: ${input.platform}`,
    `Time: ${describeSlot(input.record)}`,
    `What happened: ${input.what}`,
  ];
  if (input.httpStatus !== undefined || input.code !== undefined) {
    lines.push(`HTTP status: ${input.httpStatus ?? "none"}, error code: ${input.code ?? "none"}`);
  }
  if (input.attempts !== undefined) {
    lines.push(`Attempts: ${input.attempts} of ${input.maxAttempts ?? 3}`);
  }
  lines.push(`Next step: ${input.next}`);
  if (input.texts) lines.push("", "Texts:", input.texts);
  return lines.join("\n");
}

export const stemOf = recordStem;

/** PST-16: the reminder to make the private TikTok post public (title names the slug, as the spec says). */
export const tiktokReminderTitle = (slug: string): string => `Make the TikTok post public: ${slug}`;

/** The steps of PST-16 and a field for the URL (PST-19). Plain text only. */
export function tiktokReminderBody(input: {
  stem: string;
  record: Pick<PostRecord, "date" | "time" | "timezone">;
}): string {
  return [
    `Post: ${input.stem}`,
    "Platform: tiktok",
    `Time: ${describeSlot(input.record)}`,
    "The video is on TikTok as a private post (only you can see it). Make it public:",
    "1. In the TikTok app, set the account to public (Settings and privacy, Privacy, Private account off).",
    "2. Open the video, open its privacy setting and choose Everyone for who can watch it.",
    "3. Set the account back to private before the next post (TikTok only accepts our automatic post on a private account).",
    "4. Paste the TikTok URL of the video in a comment below, or leave it: the daily job fills it when TikTok reports the public post.",
    "",
    "TikTok URL: (paste here)",
  ].join("\n");
}

/** PST-22.4: a rotated TikTok refresh token could not be written back; the old one may be dead. */
export const tiktokSecretAlertStem = "tiktok-refresh-token";

export function tiktokSecretAlertBody(): string {
  return [
    "Token: TikTok (TIKTOK_REFRESH_TOKEN)",
    "- TikTok gave a new refresh token, and writing it to the repository secret failed.",
    "- The old refresh token may be invalid now. Nothing was published to TikTok.",
    "Next step: check that OPS_SECRETS_PAT is valid (Secrets read and write on this repository), then authorize TikTok again by hand (scope video.publish) and replace the secret TIKTOK_REFRESH_TOKEN.",
  ].join("\n");
}

/** PST-24: the one short comment of an alert that closes by itself (no token, URL or body). */
export const fixedComment = (what: string, now: Date): string =>
  `Fixed: ${what}. Closed by the pipeline on ${now.toISOString().slice(0, 10)}.`;

/**
 * PST-24: closes the open issue with exactly this title and label, with a comment first. Only an
 * open issue is touched: a closed one is never reopened or commented. Returns whether it closed one.
 */
export async function closeIssue(
  gh: GitHubApi,
  input: { title: string; label: IssueKind; comment: string },
): Promise<boolean> {
  const issue = (await gh.listOpenIssues()).find(
    (i) => i.title === input.title && i.labels.includes(input.label),
  );
  if (!issue) return false;
  await gh.createComment(issue.number, input.comment);
  await gh.updateIssue(issue.number, { state: "closed" });
  return true;
}

/**
 * The close of a fixed alert is a courtesy: a failure is logged with the HTTP status and code
 * only, and never stops a step or fails a run.
 */
export async function closeIssueSafe(
  gh: GitHubApi,
  input: Parameters<typeof closeIssue>[1],
  say: (line: string) => void,
): Promise<void> {
  try {
    await closeIssue(gh, input);
  } catch (error) {
    const info = errorInfo(error);
    say(
      `close alert: error (http_status=${info.http_status ?? "none"}, code=${info.code ?? "none"})`,
    );
  }
}
