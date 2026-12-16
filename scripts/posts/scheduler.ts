/**
 * PST-11..16, PST-18, PST-25 (P6, P12): one scheduler run. For each record on `main` with a due
 * slot and an automatic platform (Instagram, YouTube, TikTok as a private Direct Post): approval
 * check, AI-label guard, hold check, idempotent publish with state commits, retries for that
 * platform only, an alert in the same run, `skipped` + alert for a missed slot. LinkedIn is not
 * touched.
 * With `dryRun` it reads, prints the plan, and writes nothing (acceptance 13).
 */
import {
  effectiveStatus,
  MAX_ATTEMPTS,
  POST_TIMEZONE,
  type PostPlatform,
  type PostRecord,
  PostRecordSchema,
  type PostState,
  PUBLISH_WINDOW_MIN,
  recordStem,
  slotInstant,
  slotState,
} from "../../packages/shared/src/posts.ts";
import { checkApproval, type VideoProbe, verifyRecordForPublish } from "./approval.ts";
import {
  cancelledRuns,
  type DailySecrets,
  makeRaise,
  parseRecords,
  type Rec,
  runDaily,
} from "./daily.ts";
import type { GitHubApi } from "./github.ts";
import { checkHold, HOLD_LABEL } from "./hold.ts";
import { ContainerFailedError, type InstagramApi, instagramCaption } from "./instagram.ts";
import {
  alertBody,
  closeIssueSafe,
  describeSlot,
  type EnsureIssue,
  ensureIssue,
  findOpenIssue,
  fixedComment,
  issueTitle,
  notMergedTitle,
  tiktokReminderBody,
  tiktokReminderTitle,
  tiktokSecretAlertBody,
  tiktokSecretAlertStem,
  upsertIssue,
} from "./issues.ts";
import { ApiError, errorInfo, type FetchLike, mask, type Out } from "./mask.ts";
import { SecretWriteError } from "./secrets.ts";
import { emptyState, StatePushError, type StateStore } from "./state.ts";
import {
  type CreatorInfo,
  PRIVATE_ACCOUNT_CODE,
  type PublishStatus,
  TIKTOK_TITLE_MAX,
  type TiktokApi,
  tiktokOutcome,
  tiktokTitle,
  tiktokUrl,
} from "./tiktok.ts";
import { type YoutubeApi, youtubeDescription } from "./youtube.ts";

export const AUTOMATIC_PLATFORMS = [
  "instagram",
  "youtube",
  "tiktok",
] as const satisfies readonly PostPlatform[];
export const RETRY_LABEL = "retry";

export interface RecordFile {
  /** Repo-relative path, e.g. `posts/2026/2026-11-26-restart-after-gap.json`. */
  path: string;
  text: string;
}

export interface SchedulerDeps {
  gh: GitHubApi;
  store: StateStore;
  instagram: InstagramApi;
  youtube: YoutubeApi;
  tiktok: TiktokApi;
  probe: VideoProbe;
  files: readonly RecordFile[];
  now: Date;
  /** The current time, read again right before an irreversible call (H1). Default `() => new Date()`. */
  clock?: () => Date;
  postTime: string;
  approverLogin: string | null;
  dryRun: boolean;
  out: Out;
  /** PST-15, #375: platforms whose AI label the pipeline sets (default `AI_LABEL_PLATFORMS`). */
  aiLabelPlatforms?: readonly PostPlatform[];
  /**
   * What the daily steps need besides the clients above (PST-11: every run reconciles, so a
   * scheduler run does the daily steps that have not run today). Without it only the cancelled
   * runs and the missing reminders are reconciled.
   */
  daily?: { fetch: FetchLike; workflowText: string | null; secrets: DailySecrets };
}

type ResolvedDeps = SchedulerDeps & { clock: () => Date };

export interface SchedulerReport {
  lines: string[];
  /** Platforms that failed or were skipped in this run (a non-zero exit). */
  failures: number;
  /** Errors that stopped one platform without a verdict (for example a GitHub 5xx). */
  errors: number;
}

type Entry = NonNullable<PostState["platforms"][PostPlatform]>;
export const blank = (): Entry => ({
  status: "queued",
  attempts: 0,
  platform_id: null,
  url: null,
  published_at: null,
  issue: null,
  error: null,
  metrics: null,
});

/** Texts to copy when a post has to be made by hand. */
export function textsOf(record: PostRecord, platform: PostPlatform): string {
  const e = record.platforms[platform];
  if (!e) return "";
  const parts: string[] = [];
  if ("title" in e && e.title) parts.push(`Title: ${e.title}`);
  parts.push(`Caption: ${e.caption}`);
  if (e.hashtags.length > 0) parts.push(`Hashtags: ${e.hashtags.join(" ")}`);
  if (e.link) parts.push(`Link: ${e.link}`);
  if (e.alt_text) parts.push(`Alt text: ${e.alt_text}`);
  parts.push(`Text version: ${e.text_version}`);
  return parts.join("\n");
}

/**
 * PST-15, #375: the platforms whose API sets the platform's own AI label. YouTube
 * `status.containsSyntheticMedia` (always true), Instagram `is_ai_generated` (the "AI info"
 * label), TikTok `post_info.is_aigc`. The ops variable `POSTS_AI_LABEL_PLATFORMS` (a comma list)
 * can narrow it, e.g. to `youtube` if a platform starts to refuse its field: that platform is then
 * a reminder again for `ai_label: true` records.
 */
export const AI_LABEL_PLATFORMS: readonly PostPlatform[] = ["youtube", "instagram", "tiktok"];

/** `POSTS_AI_LABEL_PLATFORMS`: unset or empty is the default; unknown names are an error. */
export function parseAiLabelPlatforms(value: string | undefined): readonly PostPlatform[] {
  if (!value?.trim()) return AI_LABEL_PLATFORMS;
  const names = value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const n of names) {
    if (!(AI_LABEL_PLATFORMS as readonly string[]).includes(n)) {
      throw new Error(`POSTS_AI_LABEL_PLATFORMS: unknown platform ${n}`);
    }
  }
  return names as PostPlatform[];
}

/**
 * PST-15, PST-17: is this platform of the record in reminder mode (a person posts by hand)?
 * Only for an `ai_label: true` record on a platform whose AI label the pipeline cannot set
 * (`labeled`). LinkedIn is not part of the pipeline (product owner decision 2026-12-09, #270).
 */
export function isReminderPlatform(
  record: PostRecord,
  platform: PostPlatform,
  labeled: readonly PostPlatform[] = AI_LABEL_PLATFORMS,
): boolean {
  return record.ai_label && !labeled.includes(platform);
}

/** PST-15, PST-17: the platforms of a record that are in reminder mode. */
export function reminderPlatforms(
  record: PostRecord,
  labeled: readonly PostPlatform[] = AI_LABEL_PLATFORMS,
): PostPlatform[] {
  return AUTOMATIC_PLATFORMS.filter(
    (p) => record.platforms[p] && isReminderPlatform(record, p, labeled),
  );
}

/**
 * PST-15, PST-17, PST-24: the reminder issue of one platform in reminder mode, label step first.
 * One per stem and platform: an existing one (also a closed one) is kept, never opened again.
 */
export async function ensureReminder(
  gh: GitHubApi,
  record: PostRecord,
  stem: string,
  platform: PostPlatform,
): Promise<{ number: number; created: boolean }> {
  return ensureIssue(gh, { ...reminderInput(gh, record, stem, platform), once: true });
}

function reminderInput(
  gh: GitHubApi,
  record: PostRecord,
  stem: string,
  platform: PostPlatform,
): EnsureIssue {
  return {
    title: issueTitle("post-reminder", stem, platform),
    labels: ["post-reminder"],
    body: [
      `Post: ${stem}`,
      `Platform: ${platform}`,
      `Time: ${describeSlot(record)}`,
      "First: set the AI label in the app (the API has no field for it). Then post by hand.",
      "",
      "Texts:",
      textsOf(record, platform),
      "",
      `Video: release ${record.video.release} in ${gh.repo}`,
    ].join("\n"),
  };
}

/** Records whose post time is older than this are not reconciled for reminders (bounds searches). */
export const REMINDER_LOOKBACK_H = 48;

export interface ReminderDeps {
  gh: GitHubApi;
  store: StateStore;
  /** The PST-09 video probe; `null` (the daily job has no ffprobe): the approval check only. */
  probe: VideoProbe | null;
  approverLogin: string | null;
  now: Date;
  dryRun: boolean;
  out: Out;
  /** PST-15, #375: platforms whose AI label the pipeline sets (default `AI_LABEL_PLATFORMS`). */
  aiLabelPlatforms?: readonly PostPlatform[];
}

/** The set key of a reminder that was ensured in this run. */
export const reminderKey = (stem: string, platform: PostPlatform): string => `${stem}:${platform}`;

/**
 * PST-11, PST-15, PST-17: opens the reminder issue of every platform in reminder mode that has
 * none, for a record whose post time is at most `REMINDER_LOOKBACK_H` ago (future ones too), and
 * only when it passes the PST-10 approval check (with a probe, also the PST-09 validation). A
 * reminder that is open while the record fails the approval check is closed with a short comment;
 * a closed one is never opened again. Nothing is written to the state. A platform that is
 * published, skipped or failed needs none. Returns the ensured keys and how many were opened.
 */
export async function reconcileReminders(
  d: ReminderDeps,
  records: readonly Rec[],
  say: (line: string) => void,
): Promise<{ ensured: Set<string>; opened: number }> {
  const ensured = new Set<string>();
  let opened = 0;
  const oldest = d.now.getTime() - REMINDER_LOOKBACK_H * 3_600_000;
  for (const { file, record, stem } of records) {
    const platforms = reminderPlatforms(record, d.aiLabelPlatforms);
    if (platforms.length === 0) continue;
    if (slotInstant(record.date, record.time, record.timezone).getTime() < oldest) continue;
    const state = await d.store.read(stem);
    const input = {
      recordPath: file.path,
      approverLogin: d.approverLogin,
    };
    type Check = { ok: true } | { ok: false; reason: string };
    let approval: Promise<Check> | undefined;
    const approved = (): Promise<Check> => {
      approval ??= checkApproval(d.gh, input);
      return approval;
    };
    let full: Promise<Check> | undefined;
    const fullyChecked = (): Promise<Check> => {
      const probe = d.probe;
      if (!probe) return approved();
      full ??= verifyRecordForPublish(d.gh, {
        ...input,
        recordText: file.text,
        existingSlugs: records.filter((r) => r.stem !== stem).map((r) => r.record.slug),
        now: d.now,
        probe,
        out: d.out,
        mask: (value) => mask(value, d.out),
      });
      return full;
    };
    for (const platform of platforms) {
      const status = effectiveStatus(record, state, platform);
      if (status !== "ready" && status !== "queued") continue;
      if (d.dryRun) {
        say(`${stem} ${platform}: would ensure the reminder issue`);
        continue;
      }
      const existing = await d.gh.findIssueByTitle(
        issueTitle("post-reminder", stem, platform),
        "post-reminder",
      );
      ensured.add(reminderKey(stem, platform));
      if (existing) {
        if (existing.state === "open" && !(await approved()).ok) {
          say(`${stem} ${platform}: approval failed, reminder closed`);
          await closeReminderIssue(d.gh, existing.number);
        }
        continue;
      }
      const verdict = await fullyChecked();
      if (!verdict.ok) {
        say(`${stem} ${platform}: no reminder, ${verdict.reason}`);
        continue;
      }
      await d.gh.createIssue(reminderInput(d.gh, record, stem, platform));
      say(`${stem} ${platform}: reminder issue opened`);
      opened++;
    }
  }
  return { ensured, opened };
}

async function closeReminderIssue(gh: GitHubApi, number: number): Promise<void> {
  await gh.createComment(
    number,
    "The record does not pass the approval check now, so this reminder is closed. Nothing is posted for it.",
  );
  await gh.updateIssue(number, { state: "closed" });
}

/** A reminder that is open while the record does not pass approval is closed with a comment. */
export async function closeReminder(
  gh: GitHubApi,
  stem: string,
  platform: PostPlatform,
): Promise<void> {
  const issue = await gh.findIssueByTitle(
    issueTitle("post-reminder", stem, platform),
    "post-reminder",
  );
  if (issue?.state === "open") await closeReminderIssue(gh, issue.number);
}

/** PST-16: the "make it public" reminder, opened once per post (a closed one is not opened again). */
export async function ensureTiktokReminder(
  gh: GitHubApi,
  record: PostRecord,
  stem: string,
): Promise<number> {
  const result = await ensureIssue(gh, {
    title: tiktokReminderTitle(record.slug),
    labels: ["post-reminder"],
    once: true,
    body: [
      tiktokReminderBody({ stem, record }),
      "",
      "Texts:",
      textsOf(record, "tiktok"),
      "",
      `Video: release ${record.video.release} in ${gh.repo}`,
    ].join("\n"),
  });
  return result.number;
}

/** PST-19: when the public URL is known the reminder is closed with the URL in a comment. */
export async function closeTiktokReminder(gh: GitHubApi, slug: string, url: string): Promise<void> {
  const issue = await gh.findIssueByTitle(tiktokReminderTitle(slug), "post-reminder");
  if (issue?.state !== "open") return;
  await gh.createComment(issue.number, `The post is public: ${url}`);
  await gh.updateIssue(issue.number, { state: "closed" });
}

export async function runScheduler(deps: SchedulerDeps): Promise<SchedulerReport> {
  const d: ResolvedDeps = { ...deps, clock: deps.clock ?? (() => new Date()) };
  const report: SchedulerReport = { lines: [], failures: 0, errors: 0 };
  const say = (line: string): void => {
    report.lines.push(line);
    d.out(line);
  };
  const maskValue = (value: string): string => mask(value, d.out);

  const parsed = d.files.map((file) => {
    let data: unknown = null;
    try {
      data = JSON.parse(file.text);
    } catch {
      // handled below
    }
    const result = PostRecordSchema.safeParse(data);
    return { file, record: result.success ? result.data : null };
  });
  const slugs = parsed.flatMap((p) => (p.record ? [p.record.slug] : []));
  const ensured = await reconcile(d, say);

  for (const { file, record } of parsed.sort((a, b) => a.file.path.localeCompare(b.file.path))) {
    if (!record) {
      say(`invalid record file ${file.path}`);
      report.errors++;
      continue;
    }
    const slot = slotState(record, d.now);
    if (slot === "future") continue;
    for (const platform of AUTOMATIC_PLATFORMS) {
      if (!record.platforms[platform]) continue;
      const run = new PlatformRun(d, report, say, maskValue, {
        file,
        record,
        platform,
        slot,
        existingSlugs: slugs.filter((s) => s !== record.slug),
        ensured,
      });
      try {
        await run.handle();
      } catch (error) {
        const stem = recordStem(record);
        if (error instanceof StatePushError) {
          say(`${stem} ${platform}: state push failed, run stopped`);
          await run.alertPushFailure().catch(() => undefined);
          throw error;
        }
        const info = errorInfo(error);
        say(
          `${stem} ${platform}: error (http_status=${info.http_status ?? "none"}, code=${info.code ?? "none"})`,
        );
        report.errors++;
      }
    }
  }
  await alertNotMerged(d, report, say);
  await closePublishedNotMerged(
    d,
    parsed.flatMap((p) => (p.record ? [p.record] : [])),
    say,
  );
  return report;
}

/**
 * PST-11, acceptance 10: every run of the group reconciles before its own work, idempotently:
 * the cancelled runs, the missing reminder issues, and the daily steps that have not run today.
 * An error is logged with the HTTP status and code only and does not stop the publish work; a
 * rejected state push does (and alerts).
 */
async function reconcile(
  d: ResolvedDeps,
  say: (line: string) => void,
): Promise<ReadonlySet<string>> {
  const records = parseRecords(d.files, () => undefined);
  const raise = makeRaise(d, say, () => undefined);
  let ensured: ReadonlySet<string> = new Set();
  const steps: [string, () => Promise<unknown>][] = [
    [
      "reminders",
      async () => {
        ensured = (await reconcileReminders(d, records, say)).ensured;
      },
    ],
    ["cancelled-runs", () => cancelledRuns(d, say, raise)],
  ];
  const daily = d.daily;
  if (daily) {
    steps.push([
      "daily",
      () =>
        runDaily({
          gh: d.gh,
          store: d.store,
          instagram: d.instagram,
          youtube: d.youtube,
          tiktok: d.tiktok,
          approverLogin: d.approverLogin,
          fetch: daily.fetch,
          files: d.files,
          workflowText: daily.workflowText,
          now: d.now,
          postTime: d.postTime,
          secrets: daily.secrets,
          dryRun: d.dryRun,
          out: d.out,
          ...(d.aiLabelPlatforms ? { aiLabelPlatforms: d.aiLabelPlatforms } : {}),
          fromScheduler: true,
        }),
    ]);
  }
  for (const [name, step] of steps) {
    try {
      await step();
    } catch (error) {
      if (error instanceof StatePushError) {
        say(`reconcile ${name}: state push failed, run stopped`);
        if (!d.dryRun) {
          await upsertIssue(d.gh, {
            kind: "post-alert",
            stem: "reconcile",
            platform: "all",
            body: "The state commit of the reconcile could not be pushed, so the run stopped before any publish step.\nNext step: check the ops repository for a conflicting push, then run the scheduler again inside the window.",
          }).catch(() => undefined);
        }
        throw error;
      }
      const info = errorInfo(error);
      say(
        `reconcile ${name}: error (http_status=${info.http_status ?? "none"}, code=${info.code ?? "none"})`,
      );
    }
  }
  return ensured;
}

/** PST-24 (d): the "record not merged" alert of a record that is published now closes. */
async function closePublishedNotMerged(
  d: ResolvedDeps,
  records: PostRecord[],
  say: (line: string) => void,
): Promise<void> {
  if (d.dryRun) return;
  const oldest = d.now.getTime() - 7 * 86_400_000;
  for (const record of records) {
    if (slotInstant(record.date, record.time, record.timezone).getTime() < oldest) continue;
    const state = await d.store.read(recordStem(record));
    if (!Object.values(state?.platforms ?? {}).some((p) => p?.status === "published")) continue;
    await closeIssueSafe(
      d.gh,
      {
        title: notMergedTitle(recordStem(record)),
        label: "post-alert",
        comment: fixedComment("a platform is published", d.now),
      },
      say,
    );
  }
}

/** The `time` of the record file at `ref`, or null when it is missing or does not parse. */
async function headRecordTime(d: ResolvedDeps, path: string, ref: string): Promise<string | null> {
  const text = await d.gh.getFileText(path, ref);
  if (text === null) return null;
  try {
    const parsed = PostRecordSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.time : null;
  } catch {
    return null;
  }
}

/** T16: a record PR still open at post time gets one `post-alert` "record not merged". */
async function alertNotMerged(
  d: ResolvedDeps,
  report: SchedulerReport,
  say: (line: string) => void,
): Promise<void> {
  const pulls = await d.gh.listOpenPulls();
  for (const pull of pulls) {
    const files = await d.gh.listPullFiles(pull.number);
    const only = files.length === 1 ? files[0] : undefined;
    const match =
      only && /^posts\/\d{4}\/(\d{4}-\d{2}-\d{2})-([a-z0-9-]+)\.json$/.exec(only.filename);
    if (!match || only?.status !== "added") continue;
    const [, date = "", slug = ""] = match;
    // P15: the slot is the record's own time, read from the PR head; `POST_TIME` only if it cannot be read.
    const record = {
      date,
      slug,
      time: (await headRecordTime(d, only.filename, pull.head_sha)) ?? d.postTime,
      timezone: POST_TIMEZONE,
    } as const;
    if (slotState(record, d.now) !== "due") continue;
    const stem = `${date}-${slug}`;
    say(`${stem}: record not merged at post time`);
    report.failures++;
    if (d.dryRun) continue;
    await ensureIssue(d.gh, {
      title: notMergedTitle(stem),
      labels: ["post-alert"],
      body: alertBody({
        record,
        platform: "all",
        what: `The record PR #${pull.number} is not merged at post time, so nothing is published.`,
        next: "Move the record to a new date in the PR (P11), then it is merged for that slot.",
      }),
    });
  }
}

interface PlatformJob {
  file: RecordFile;
  record: PostRecord;
  platform: PostPlatform;
  slot: "due" | "missed";
  existingSlugs: readonly string[];
  /** Reminders already ensured by this run's reconcile (`reminderKey`). */
  ensured: ReadonlySet<string>;
}

class PlatformRun {
  readonly #d: ResolvedDeps;
  readonly #report: SchedulerReport;
  readonly #say: (line: string) => void;
  readonly #mask: (value: string) => string;
  readonly #j: PlatformJob;
  readonly #stem: string;
  #state: PostState = emptyState();

  constructor(
    d: ResolvedDeps,
    report: SchedulerReport,
    say: (line: string) => void,
    maskValue: (value: string) => string,
    job: PlatformJob,
  ) {
    this.#d = d;
    this.#report = report;
    this.#say = say;
    this.#mask = maskValue;
    this.#j = job;
    this.#stem = recordStem(job.record);
  }

  get #cur(): Entry | null {
    return this.#state.platforms[this.#j.platform] ?? null;
  }

  #log(text: string): void {
    this.#say(`${this.#stem} ${this.#j.platform}: ${text}`);
  }

  // --- writes (all guarded by dry run) -------------------------------------------------------

  async #commit(entry: Entry | null, note: string): Promise<void> {
    const platforms = { ...this.#state.platforms };
    if (entry) platforms[this.#j.platform] = entry;
    else delete platforms[this.#j.platform];
    this.#state = { ...this.#state, platforms };
    await this.#d.store.write(this.#stem, this.#state);
    await this.#d.store.commitAndPush(
      `chore(posts-state): ${this.#stem} ${this.#j.platform} ${note}`,
    );
  }

  async #alert(
    input: Omit<Parameters<typeof alertBody>[0], "record" | "platform">,
  ): Promise<number | null> {
    return upsertIssue(this.#d.gh, {
      kind: "post-alert",
      stem: this.#stem,
      platform: this.#j.platform,
      body: alertBody({ ...input, record: this.#j.record, platform: this.#j.platform }),
    });
  }

  async alertPushFailure(): Promise<void> {
    await this.#alert({
      what: "The state commit could not be pushed, so the run stopped before the next publish step.",
      next: "Check the ops repository for a conflicting push, then run the scheduler again inside the window.",
    });
  }

  // --- the flow ------------------------------------------------------------------------------

  async handle(): Promise<void> {
    const { record, platform, slot } = this.#j;
    this.#state = (await this.#d.store.read(this.#stem)) ?? emptyState();
    const cur = this.#cur;
    const status = effectiveStatus(record, this.#state, platform);
    const deadYoutube =
      platform === "youtube" && cur?.status === "queued" && cur.platform_id === null;

    let retry = false;
    if (status === "failed" || deadYoutube) {
      const alertIssue = await findOpenIssue(this.#d.gh, "post-alert", this.#stem, platform);
      retry = alertIssue?.labels.includes(RETRY_LABEL) ?? false;
      if (retry && alertIssue && slot === "missed") {
        // PST-18: outside the window the retry is refused in a comment.
        if (!this.#d.dryRun) {
          await this.#d.gh.createComment(
            alertIssue.number,
            "The window has ended, so this post cannot be retried. A new time needs a new record.",
          );
          await this.#d.gh.removeLabel(alertIssue.number, RETRY_LABEL);
        }
        this.#log("retry refused, the window has ended");
        return;
      }
    }
    if (status !== "ready" && status !== "queued" && !(status === "failed" && retry)) return;

    if (slot === "missed") return this.#missed();
    return this.#due(retry, deadYoutube);
  }

  /** PST-12: never late. A queued post that is already public is recorded instead. */
  async #missed(): Promise<void> {
    const { record } = this.#j;
    // Reminder mode (PST-15): the product owner posts by hand. The reminder issue is ensured by
    // the reconcile of every run (PST-11, PST-17); the status stays as it is.
    if (isReminderPlatform(record, this.#j.platform, this.#d.aiLabelPlatforms)) return;
    const cur = this.#cur;
    if (cur?.status === "queued" && cur.platform_id && !this.#d.dryRun) {
      try {
        if (await this.#resumeIsPublic(cur.platform_id)) return;
      } catch {
        // the platform could not be asked: the slot is skipped below
      }
    }
    if (this.#j.platform === "tiktok" && cur?.status === "queued" && cur.platform_id) {
      // The post exists at TikTok but is not complete: never "skipped", the owner checks the app.
      this.#log("window ended, the TikTok post is not complete, set to failed");
      this.#report.failures++;
      if (this.#d.dryRun) return;
      const issue = await this.#alert({
        what: "The TikTok upload has an id but it is not complete, and the window ended.",
        next: "Check the TikTok app for this post. A new time needs a new record.",
      });
      await this.#commit(
        { ...cur, status: "failed", issue, error: { http_status: null, code: "not_public" } },
        "failed",
      );
      return;
    }
    this.#log("window ended, will be skipped");
    this.#report.failures++;
    if (this.#d.dryRun) return;
    const issue = await this.#alert({
      what: `Not published inside the ${PUBLISH_WINDOW_MIN}-minute window. It is skipped and never published late.`,
      next: "A new time needs a new record.",
    });
    await this.#commit({ ...(cur ?? blank()), status: "skipped", issue }, "skipped");
  }

  /** Read-only: is the queued id already public? Records `published` if so. */
  async #resumeIsPublic(id: string): Promise<boolean> {
    if (this.#j.platform === "instagram") {
      if ((await this.#d.instagram.containerStatus(id)) !== "PUBLISHED") return false;
      await this.#published(id, null, this.#cur?.attempts ?? 0);
      return true;
    }
    if (this.#j.platform === "tiktok") {
      const token = (await this.#d.tiktok.session()).accessToken;
      const outcome = tiktokOutcome(await this.#d.tiktok.publishStatus(token, id));
      if (outcome.kind !== "published") return false;
      const url = await this.#tiktokUrl(token, outcome.publicPostId);
      await this.#published(id, url, this.#cur?.attempts ?? 0);
      return true;
    }
    const token = this.#mask(await this.#d.youtube.accessToken());
    const status = await this.#d.youtube.videoStatus(token, id);
    if (status?.privacyStatus !== "public" || status.rejected) return false;
    await this.#published(id, `https://www.youtube.com/shorts/${id}`, this.#cur?.attempts ?? 0);
    return true;
  }

  async #due(retry: boolean, deadYoutube: boolean): Promise<void> {
    const { record, platform, file } = this.#j;
    const cur = this.#cur;

    if (platform === "youtube" && cur?.status === "queued" && cur.platform_id) {
      return this.#resumeYoutube(cur.platform_id, cur.attempts);
    }
    if (platform === "tiktok" && cur?.status === "queued" && cur.platform_id) {
      // PST-13: a publish id exists, so TikTok is asked and no second init ever starts.
      return this.#resumeTiktok(cur.platform_id, cur.attempts);
    }
    if (platform === "tiktok" && cur?.status === "failed" && cur.platform_id) {
      // A failure that kept the id (retry label): a new init only when TikTok says FAILED.
      if (!(await this.#tiktokRetryGate(cur.platform_id, cur.attempts))) return;
    }
    if (deadYoutube && !retry) {
      // PST-14a: never upload again by itself after a dead run.
      this.#log("queued without a video id, set to failed");
      this.#report.failures++;
      if (this.#d.dryRun) return;
      const issue = await this.#alert({
        what: "The upload started but no video id was stored.",
        next: "Check YouTube Studio for this video. If it is not there, add the label `retry`.",
      });
      await this.#commit(
        {
          ...(cur ?? blank()),
          status: "failed",
          issue,
          error: { http_status: null, code: "no_video_id" },
        },
        "failed",
      );
      return;
    }

    const verdict = await verifyRecordForPublish(this.#d.gh, {
      recordPath: file.path,
      recordText: file.text,
      approverLogin: this.#d.approverLogin,
      existingSlugs: this.#j.existingSlugs,
      now: this.#d.now,
      probe: this.#d.probe,
      out: this.#d.out,
      mask: this.#mask,
    });
    if (!verdict.ok) {
      const codes = verdict.failures.map((f) => f.code).join(", ");
      this.#log(`not approved or invalid (${verdict.reason}${codes ? `: ${codes}` : ""})`);
      this.#report.failures++;
      if (this.#d.dryRun) return;
      const issue = await this.#alert({
        what: `${verdict.reason}${codes ? ` (${codes})` : ""}. Nothing was published.`,
        next: "Fix the record through a new merged PR for a new slot.",
      });
      if (isReminderPlatform(record, platform, this.#d.aiLabelPlatforms))
        await closeReminder(this.#d.gh, this.#stem, platform);
      await this.#commit(
        {
          ...(cur ?? blank()),
          status: "failed",
          issue,
          error: { http_status: null, code: "not_approved" },
        },
        "failed",
      );
      return;
    }

    if (isReminderPlatform(record, platform, this.#d.aiLabelPlatforms)) {
      // PST-15: no automatic post when the platform API has no AI-label field (YouTube has one).
      this.#log("ai_label is true, reminder issue instead of an automatic post");
      if (this.#d.dryRun) return;
      // The reconcile of this run already ensured it: no second search.
      if (!this.#j.ensured.has(reminderKey(this.#stem, platform))) {
        await ensureReminder(this.#d.gh, record, this.#stem, platform);
      }
      return;
    }

    const held = await checkHold(this.#d.gh, { stem: this.#stem, prNumber: verdict.prNumber });
    if (held.held) return this.#heldAlert(held.source);

    // PST-18: a `retry` label allows one more attempt.
    const base = retry ? MAX_ATTEMPTS - 1 : (cur?.attempts ?? 0);
    const job = {
      prNumber: verdict.prNumber,
      assetId: verdict.assetId,
      bytes: verdict.asset,
      durationS: verdict.durationS,
      retry,
      // L4: a queued platform found at MAX_ATTEMPTS is asked as usual; a failure then ends in the alert.
      attempt: Math.min(base + 1, MAX_ATTEMPTS),
    };
    if (this.#d.dryRun) {
      this.#log(`would publish (attempt ${job.attempt} of ${MAX_ATTEMPTS})`);
      return;
    }
    // TikTok removes the label itself after the hold check right before init (a hold keeps it).
    if (retry && platform !== "tiktok") {
      const alertIssue = await findOpenIssue(this.#d.gh, "post-alert", this.#stem, platform);
      if (alertIssue) await this.#d.gh.removeLabel(alertIssue.number, RETRY_LABEL);
    }
    if (platform === "instagram") return this.#instagram(job);
    return platform === "youtube" ? this.#youtube(job) : this.#tiktok(job);
  }

  async #heldAlert(source: string): Promise<void> {
    this.#log(`held by the label ${HOLD_LABEL} on ${source}`);
    this.#report.failures++;
    if (this.#d.dryRun) return;
    // The platform stays as it is; the missed-slot rule skips it if the window ends first.
    await this.#alert({
      what: `Not published: the label \`${HOLD_LABEL}\` is on ${source}.`,
      next: "Remove the label inside the window to let the next run continue. After the window the slot is skipped.",
    });
  }

  /** H1: the window closed before the irreversible call: skipped + alert, never published late. */
  #lateNow(): boolean {
    return slotState(this.#j.record, this.#d.clock()) !== "due";
  }

  async #lateSkip(platformId: string | null): Promise<void> {
    this.#log("window ended before the publish call, skipped");
    this.#report.failures++;
    const issue = await this.#alert({
      what: `The ${PUBLISH_WINDOW_MIN}-minute window ended before the publish call. It is skipped and never published late.`,
      next: "A new time needs a new record.",
    });
    await this.#commit(
      { ...(this.#cur ?? blank()), status: "skipped", platform_id: platformId, issue },
      "skipped",
    );
  }

  async #published(id: string, url: string | null, attempts: number): Promise<void> {
    const tiktok = this.#j.platform === "tiktok";
    // PST-16: the reminder to make the private post public, opened once, linked in the state.
    const reminder =
      tiktok && url === null
        ? await ensureTiktokReminder(this.#d.gh, this.#j.record, this.#stem)
        : null;
    await this.#commit(
      {
        ...(this.#cur ?? blank()),
        status: "published",
        attempts,
        platform_id: id,
        url,
        published_at: this.#d.clock().toISOString(),
        issue: reminder ?? this.#cur?.issue ?? null,
        error: null,
      },
      "published",
    );
    this.#log("published");
    // PST-24 (a): the failed-upload alert of this platform closes after the success.
    await closeIssueSafe(
      this.#d.gh,
      {
        title: issueTitle("post-alert", this.#stem, this.#j.platform),
        label: "post-alert",
        comment: fixedComment(`the ${this.#j.platform} post is published`, this.#d.clock()),
      },
      this.#say,
    );
    if (tiktok) {
      if (url === null) this.#log("private post, make it public in the app (reminder issue)");
      return;
    }
    if (url === null) {
      // L2: no permalink yet; the daily job reads it. No extra API call now.
      this.#log("permalink to read by the daily job");
    }
  }

  /** A failed attempt: state, alert, in the same run (PST-18, PST-25). */
  async #fail(input: {
    attempt: number;
    platformId: string | null;
    error: unknown;
    what: string;
    forceFinal?: boolean;
    next?: string;
    texts?: string;
  }): Promise<void> {
    const info = errorInfo(input.error);
    const final = input.forceFinal === true || input.attempt >= MAX_ATTEMPTS;
    this.#report.failures++;
    this.#log(
      `${final ? "failed" : "attempt failed"} (http_status=${info.http_status ?? "none"}, code=${info.code ?? "none"})`,
    );
    const issue = await this.#alert({
      what: input.what,
      httpStatus: info.http_status,
      code: info.code,
      attempts: input.attempt,
      maxAttempts: MAX_ATTEMPTS,
      next:
        input.next ??
        (final
          ? "No more automatic attempts. Add the label `retry` to this issue to try once more inside the window."
          : "The next scheduler run retries this platform only."),
      ...(input.texts ? { texts: input.texts } : {}),
    });
    await this.#commit(
      {
        ...(this.#cur ?? blank()),
        status: final ? "failed" : "queued",
        attempts: input.attempt,
        platform_id: input.platformId,
        issue,
        error: { http_status: info.http_status, code: info.code },
      },
      final ? "failed" : "attempt failed",
    );
  }

  // --- Instagram (PST-14) ----------------------------------------------------------------------

  async #instagram(job: {
    prNumber: number;
    assetId: number;
    bytes: Uint8Array;
    attempt: number;
  }): Promise<void> {
    const ig = this.#d.instagram;
    const entry = this.#j.record.platforms.instagram;
    if (!entry) return;
    let containerId = this.#cur?.platform_id ?? null;
    try {
      if (containerId) {
        const status = await ig.containerStatus(containerId);
        if (status === "PUBLISHED") return this.#published(containerId, null, job.attempt);
        if (status === "ERROR" || status === "EXPIRED") containerId = null;
      }
      for (let tries = 0; tries < 2; tries++) {
        if (containerId === null) {
          const url = this.#mask(await this.#d.gh.assetSignedUrl(job.assetId));
          containerId = await ig.createReelContainer({
            videoUrl: url,
            caption: instagramCaption(entry),
            aiGenerated: this.#j.record.ai_label, // a reminder otherwise (isReminderPlatform)
          });
          // PST-13: queued with the container id is pushed before the container is published.
          await this.#commit(
            {
              ...(this.#cur ?? blank()),
              status: "queued",
              attempts: job.attempt,
              platform_id: containerId,
              error: null,
            },
            "queued",
          );
        }
        try {
          if ((await ig.waitUntilReady(containerId)) === "PUBLISHED") {
            return this.#published(containerId, null, job.attempt);
          }
          break;
        } catch (error) {
          // An expired URL inside the window is retried once with a new container and URL.
          if (error instanceof ContainerFailedError && error.status === "EXPIRED" && tries === 0) {
            containerId = null;
            continue;
          }
          throw error;
        }
      }
      if (containerId === null) throw new Error("no container");
      // PST-36: the hold is read again right before the irreversible call.
      const held = await checkHold(this.#d.gh, { stem: this.#stem, prNumber: job.prNumber });
      if (held.held) return this.#heldAlert(held.source);
      // H1: the clock is read again right before the irreversible call.
      if (this.#lateNow()) return this.#lateSkip(containerId);
      const mediaId = await ig.publish(containerId);
      let url: string | null = null;
      try {
        url = await ig.permalink(mediaId);
      } catch {
        // the post is public; the permalink is filled by the verification (P2)
      }
      return this.#published(mediaId, url, job.attempt);
    } catch (error) {
      if (error instanceof StatePushError) throw error;
      let id = error instanceof ContainerFailedError ? null : containerId;
      if (id) {
        // Unknown outcome (PST-13): ask the platform before recording a failure.
        try {
          if ((await ig.containerStatus(id)) === "PUBLISHED")
            return this.#published(id, null, job.attempt);
        } catch {
          // keep the id; the next run asks again
        }
      } else id = null;
      return this.#fail({
        attempt: job.attempt,
        platformId: id,
        error,
        what: "The Instagram upload did not finish.",
      });
    }
  }

  // --- YouTube (PST-14a) -----------------------------------------------------------------------

  async #youtube(job: { prNumber: number; bytes: Uint8Array; attempt: number }): Promise<void> {
    const yt = this.#d.youtube;
    const entry = this.#j.record.platforms.youtube;
    if (!entry || !("title" in entry)) return;
    const before = this.#cur;
    const token = this.#mask(await yt.accessToken());
    // Queued with no id is pushed BEFORE the upload starts (PST-13).
    await this.#commit(
      {
        ...(before ?? blank()),
        status: "queued",
        attempts: job.attempt,
        platform_id: null,
        error: null,
      },
      "queued",
    );
    // PST-36: hold again right before the upload; a hold here undoes the queued marker.
    const held = await checkHold(this.#d.gh, { stem: this.#stem, prNumber: job.prNumber });
    if (held.held) {
      await this.#commit(before, "held, restored");
      return this.#heldAlert(held.source);
    }
    if (this.#lateNow()) return this.#lateSkip(null);
    let id: string;
    try {
      const session = this.#mask(
        await yt.startUpload(token, {
          title: entry.title,
          description: youtubeDescription(entry),
          size: job.bytes.byteLength,
        }),
      );
      id = await yt.upload(session, job.bytes);
    } catch (error) {
      // The upload may have created a video: failed, never an automatic second upload.
      return this.#fail({
        attempt: job.attempt,
        platformId: null,
        error,
        forceFinal: true,
        what: "The YouTube upload did not finish and the outcome is unknown.",
        next: "Check YouTube Studio for this video. If it is not there, add the label `retry`.",
      });
    }
    await this.#commit(
      {
        ...(this.#cur ?? blank()),
        status: "queued",
        attempts: job.attempt,
        platform_id: id,
        error: null,
      },
      "queued with id",
    );
    return this.#confirmYoutube(token, id, job.attempt);
  }

  async #resumeYoutube(id: string, attempts: number): Promise<void> {
    if (this.#d.dryRun) {
      this.#log("would ask YouTube for the status of the stored video id");
      return;
    }
    const attempt = Math.min(attempts + 1, MAX_ATTEMPTS);
    try {
      const token = this.#mask(await this.#d.youtube.accessToken());
      return await this.#confirmYoutube(token, id, attempt);
    } catch (error) {
      if (error instanceof StatePushError) throw error;
      return this.#fail({
        attempt,
        platformId: id,
        error,
        what: "The YouTube status could not be read.",
      });
    }
  }

  async #confirmYoutube(token: string, id: string, attempt: number): Promise<void> {
    let status: Awaited<ReturnType<YoutubeApi["videoStatus"]>>;
    try {
      status = await this.#d.youtube.videoStatus(token, id);
    } catch (error) {
      return this.#fail({
        attempt,
        platformId: id,
        error,
        what: "The YouTube status could not be read.",
      });
    }
    if (status?.privacyStatus === "public" && !status.rejected)
      return this.#published(id, `https://www.youtube.com/shorts/${id}`, attempt);
    return this.#fail({
      attempt,
      platformId: id,
      error: new ApiError("YouTube", null, "not_public"),
      forceFinal: true,
      what: "YouTube has the video, but it is not public or was rejected.",
      next: "Fix it in YouTube Studio. The texts are below.",
      texts: textsOf(this.#j.record, "youtube"),
    });
  }

  // --- TikTok (PST-16, P12) --------------------------------------------------------------------

  /** The public URL from a public post id, or null (no id yet, or the username is not known). */
  async #tiktokUrl(token: string, publicPostId: string | null): Promise<string | null> {
    if (publicPostId === null) return null;
    try {
      return tiktokUrl((await this.#d.tiktok.creatorInfo(token)).username, publicPostId);
    } catch {
      return null; // the daily job fills the URL later
    }
  }

  /** PST-22.4: a rotated refresh token that could not be saved is an alert at once. */
  async #tiktokTokenFailure(
    error: unknown,
    attempt: number,
    platformId: string | null = null,
  ): Promise<void> {
    if (error instanceof StatePushError) throw error;
    if (error instanceof SecretWriteError) {
      await upsertIssue(this.#d.gh, {
        kind: "token-expiry",
        stem: tiktokSecretAlertStem,
        platform: "tiktok",
        body: tiktokSecretAlertBody(),
      });
      return this.#fail({
        attempt,
        platformId,
        error: new ApiError("TikTok", null, "secret_write_failed"),
        forceFinal: true,
        what: "TikTok gave a new refresh token and it could not be saved, so the run stopped before the upload.",
        next: "Make a new TikTok refresh token by hand (see the token-expiry issue), then add the label `retry` inside the window.",
      });
    }
    return this.#fail({
      attempt,
      platformId,
      error,
      what: "The TikTok access token or the creator check failed.",
    });
  }

  /** True only when TikTok reports FAILED for the stored id; otherwise nothing new starts. */
  async #tiktokRetryGate(id: string, attempts: number): Promise<boolean> {
    if (this.#d.dryRun) {
      this.#log("would ask TikTok for the status of the stored publish id before a retry");
      return false;
    }
    let token: string;
    let status: PublishStatus;
    try {
      token = (await this.#d.tiktok.session()).accessToken;
      status = await this.#d.tiktok.publishStatus(token, id);
    } catch (error) {
      if (error instanceof StatePushError) throw error;
      const info = errorInfo(error);
      this.#log(
        `retry refused, the TikTok status is unknown (http_status=${info.http_status ?? "none"}, code=${info.code ?? "none"})`,
      );
      this.#report.failures++;
      return false;
    }
    const outcome = tiktokOutcome(status);
    if (outcome.kind === "failed") return true;
    if (outcome.kind === "published") {
      await this.#published(id, await this.#tiktokUrl(token, outcome.publicPostId), attempts);
      return false;
    }
    this.#log("retry refused, TikTok is still processing the stored post");
    this.#report.failures++;
    return false;
  }

  async #tiktok(job: {
    prNumber: number;
    bytes: Uint8Array;
    durationS: number;
    attempt: number;
    retry: boolean;
  }): Promise<void> {
    const tt = this.#d.tiktok;
    const entry = this.#j.record.platforms.tiktok;
    if (!entry) return;
    const before = this.#cur;
    let token: string;
    let creator: CreatorInfo;
    try {
      token = (await tt.session()).accessToken;
      creator = await tt.creatorInfo(token);
    } catch (error) {
      return this.#tiktokTokenFailure(error, job.attempt);
    }
    // PST-16: the creator-info check; the video is not sent when TikTok cannot take it as private.
    const title = tiktokTitle(entry);
    const problem = !creator.privacyLevelOptions.includes("SELF_ONLY")
      ? {
          code: "no_self_only",
          what: "TikTok does not offer a private post (SELF_ONLY) for this account.",
        }
      : creator.maxDurationS !== null && job.durationS > creator.maxDurationS
        ? {
            code: "video_too_long",
            what: `The video is longer than the ${creator.maxDurationS} seconds TikTok allows for this account.`,
          }
        : title.length > TIKTOK_TITLE_MAX
          ? {
              code: "title_too_long",
              what: `The TikTok caption with its hashtags is longer than ${TIKTOK_TITLE_MAX} characters.`,
            }
          : null;
    if (problem) {
      return this.#fail({
        attempt: job.attempt,
        platformId: null,
        error: new ApiError("TikTok", null, problem.code),
        forceFinal: true,
        what: problem.what,
        next: "Nothing was posted. Fix the cause in the TikTok app or add a new record for a new slot.",
        texts: textsOf(this.#j.record, "tiktok"),
      });
    }
    // Queued with no id is pushed BEFORE init (PST-13); init alone makes nothing public.
    await this.#commit(
      {
        ...(before ?? blank()),
        status: "queued",
        attempts: job.attempt,
        platform_id: null,
        error: null,
      },
      "queued",
    );
    // PST-36: hold again right before init; a hold here undoes the queued marker.
    const held = await checkHold(this.#d.gh, { stem: this.#stem, prNumber: job.prNumber });
    if (held.held) {
      await this.#commit(before, "held, restored");
      return this.#heldAlert(held.source);
    }
    if (this.#lateNow()) return this.#lateSkip(null);
    if (job.retry) {
      const alertIssue = await findOpenIssue(this.#d.gh, "post-alert", this.#stem, "tiktok");
      if (alertIssue) await this.#d.gh.removeLabel(alertIssue.number, RETRY_LABEL);
    }
    let init: { publishId: string; uploadUrl: string };
    try {
      init = await tt.initPost(token, {
        title,
        size: job.bytes.byteLength,
        aiGenerated: this.#j.record.ai_label,
      });
    } catch (error) {
      if (errorInfo(error).code === PRIVATE_ACCOUNT_CODE) {
        return this.#fail({
          attempt: job.attempt,
          platformId: null,
          error,
          forceFinal: true,
          what: "TikTok refused the post: the TikTok account is not private. Nothing was posted.",
          next: "Set the TikTok account to private. There is no automatic retry. To try again inside the window, add the label `retry`.",
        });
      }
      // No upload happened, so nothing is public; the next run may start init again (no id yet).
      return this.#fail({
        attempt: job.attempt,
        platformId: null,
        error,
        what: "The TikTok post could not be started.",
      });
    }
    const uploadUrl = this.#mask(init.uploadUrl);
    await this.#commit(
      {
        ...(this.#cur ?? blank()),
        status: "queued",
        attempts: job.attempt,
        platform_id: init.publishId,
        error: null,
      },
      "queued with id",
    );
    try {
      await tt.upload(uploadUrl, job.bytes);
    } catch (error) {
      return this.#tiktokUploadFailed(token, init.publishId, job.attempt, error);
    }
    let status: PublishStatus;
    try {
      status = await tt.waitForStatus(token, init.publishId);
    } catch (error) {
      return this.#fail({
        attempt: job.attempt,
        platformId: init.publishId,
        error,
        what: "The TikTok status could not be read.",
      });
    }
    return this.#applyTiktokStatus(token, init.publishId, job.attempt, status);
  }

  /** An upload error is an unknown outcome (PST-13): ask TikTok before any verdict. */
  async #tiktokUploadFailed(
    token: string,
    id: string,
    attempt: number,
    error: unknown,
  ): Promise<void> {
    let status: PublishStatus | null = null;
    try {
      status = await this.#d.tiktok.publishStatus(token, id);
    } catch {
      // unknown: the id stays and the next run asks again
    }
    if (status !== null && tiktokOutcome(status).kind !== "pending") {
      return this.#applyTiktokStatus(token, id, attempt, status);
    }
    return this.#fail({
      attempt,
      platformId: id,
      error,
      what: "The TikTok upload did not finish and the outcome is unknown.",
      next: "The next scheduler run asks TikTok for the status of this post. It never starts a second post.",
    });
  }

  async #resumeTiktok(id: string, attempts: number): Promise<void> {
    if (this.#d.dryRun) {
      this.#log("would ask TikTok for the status of the stored publish id");
      return;
    }
    const attempt = Math.min(attempts + 1, MAX_ATTEMPTS);
    let token: string;
    let status: PublishStatus;
    try {
      token = (await this.#d.tiktok.session()).accessToken;
      status = await this.#d.tiktok.publishStatus(token, id);
    } catch (error) {
      if (error instanceof SecretWriteError) return this.#tiktokTokenFailure(error, attempt, id);
      if (error instanceof StatePushError) throw error;
      return this.#fail({
        attempt,
        platformId: id,
        error,
        what: "The TikTok status could not be read.",
      });
    }
    return this.#applyTiktokStatus(token, id, attempt, status);
  }

  /** PST-16: PUBLISH_COMPLETE is published (url only when public), FAILED is failed. */
  async #applyTiktokStatus(
    token: string,
    id: string,
    attempt: number,
    status: PublishStatus,
  ): Promise<void> {
    const outcome = tiktokOutcome(status);
    if (outcome.kind === "published") {
      return this.#published(id, await this.#tiktokUrl(token, outcome.publicPostId), attempt);
    }
    if (outcome.kind === "failed") {
      return this.#fail({
        attempt,
        platformId: id,
        error: new ApiError("TikTok", 200, outcome.code),
        forceFinal: true,
        what: "TikTok could not publish the video.",
        texts: textsOf(this.#j.record, "tiktok"),
      });
    }
    // Still processing: the state stays queued with the id; the next run or the daily job asks.
    this.#log("still processing at TikTok, the next run asks again");
  }
}
