/**
 * PST-23 (T18, PST-12, PST-19, PST-33, PST-11): the daily job. Every step is idempotent and skips
 * safely when it is already done: alerts go through `ensureIssue` (one issue per title; "once"
 * steps also see closed issues) and state changes are written only when something changed.
 * A step that throws is logged with the HTTP status and code only and counted; the other steps
 * still run. With `dryRun` it reads GitHub, prints the plan and writes and calls nothing else.
 */
import {
  cronLines,
  effectiveStatus,
  IG_TOKEN_WARN_DAYS,
  OPS_PAT_WARN_DAYS,
  POST_DAYS,
  POST_TIMEZONE,
  type PostPlatform,
  type PostRecord,
  PostRecordSchema,
  type PostState,
  type PostTokens,
  recordStem,
  slotState,
  TIKTOK_TOKEN_WARN_DAYS,
} from "../../packages/shared/src/posts.ts";
import { runAutoMerge } from "./automerge-run.ts";
import type { GitHubApi } from "./github.ts";
import type { InstagramApi } from "./instagram.ts";
import {
  alertBody,
  closeIssueSafe,
  type EnsureIssue,
  ensureIssue,
  fixedComment,
  issueTitle,
  tiktokSecretAlertBody,
  tiktokSecretAlertStem,
  upsertIssue,
} from "./issues.ts";
import { ApiError, errorInfo, type FetchLike, mask, type Out } from "./mask.ts";
import {
  AUTOMATIC_PLATFORMS,
  blank,
  closeTiktokReminder,
  ensureTiktokReminder,
  type RecordFile,
  reconcileReminders,
} from "./scheduler.ts";
import { SecretWriteError } from "./secrets.ts";
import { emptyState, StatePushError, type StateStore } from "./state.ts";
import { TIKTOK_SCOPE, type TiktokApi, tiktokOutcome, tiktokUrl } from "./tiktok.ts";
import {
  checkInstagramToken,
  checkOpsPat,
  checkYoutubeToken,
  type TokenVerdict,
} from "./tokens.ts";
import type { YoutubeApi } from "./youtube.ts";

export const WORKFLOWS_DIR = ".github/workflows/";
export const SCHEDULER_WORKFLOW = ".github/workflows/posts-publish.yml";
/** The ops workflows whose cancelled runs alert (PST-11). */
export const WATCHED_WORKFLOWS = [
  "posts-publish.yml",
  "posts-auto-merge.yml",
  "posts-daily.yml",
] as const;
/** Commits of the last days are checked for direct pushes under `.github/workflows/` (PST-33). */
export const TRUST_LOOKBACK_DAYS = 7;
/** A published TikTok post without a URL is polled for its public post id this long (PST-19). */
export const TIKTOK_URL_LOOKBACK_DAYS = 14;
/** A cancelled run older than this is not reconciled any more. */
export const CANCELLED_LOOKBACK_DAYS = 7;
const DAY_MS = 86_400_000;

export interface DailySecrets {
  igAccessToken?: string | undefined;
  metaAppId?: string | undefined;
  metaAppSecret?: string | undefined;
  ytClientId?: string | undefined;
  ytClientSecret?: string | undefined;
  ytRefreshToken?: string | undefined;
  opsPat?: string | undefined;
  tiktokClientKey?: string | undefined;
  tiktokClientSecret?: string | undefined;
  tiktokRefreshToken?: string | undefined;
}

export interface DailyDeps {
  gh: GitHubApi;
  store: StateStore;
  instagram: InstagramApi;
  youtube: YoutubeApi;
  tiktok: TiktokApi;
  /** Plain fetch for the token checks (stubbed in tests). */
  fetch: FetchLike;
  /** For the reminder check (PST-17): the PST-10 approval only, the daily job has no ffprobe. */
  approverLogin: string | null;
  files: readonly RecordFile[];
  /** Text of `.github/workflows/posts-publish.yml` in the ops checkout, or null. */
  workflowText: string | null;
  now: Date;
  postTime: string;
  secrets: DailySecrets;
  dryRun: boolean;
  out: Out;
  /**
   * True for the pass inside a scheduler run (PST-11): the caller already ran the always-on
   * reconcile steps (cancelled runs, missing reminders), only steps not marked today run, and
   * the unmerged-records step is left out (the publish job has no `statuses: read`). The daily
   * job itself runs every step, except a token check that is marked today.
   */
  fromScheduler?: boolean;
}

export interface DailyReport {
  lines: string[];
  /** Issues opened by this run. */
  opened: number;
  /** Steps or checks that threw or could not give a verdict. */
  errors: number;
}

/** `YYYY-MM-DD` of an instant on the wall clock of `timeZone`. */
export function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** Cron lines of a workflow file: the value of every `- cron: "..."` entry. */
export function extractCronLines(yaml: string): string[] {
  const lines: string[] = [];
  for (const line of yaml.split(/\r?\n/)) {
    const m = /^\s*-?\s*cron:\s*["']?([^"'#]+?)["']?\s*(?:#.*)?$/.exec(line);
    if (m) lines.push((m[1] as string).trim().replace(/\s+/g, " "));
  }
  return lines;
}

type StateEntry = NonNullable<PostState["platforms"][PostPlatform]>;

export interface Rec {
  file: RecordFile;
  record: PostRecord;
  stem: string;
}

/** The valid records, sorted by path; `say` hears about an invalid file. */
export function parseRecords(files: readonly RecordFile[], say: (line: string) => void): Rec[] {
  const records: Rec[] = [];
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    let data: unknown = null;
    try {
      data = JSON.parse(file.text);
    } catch {
      // reported below
    }
    const parsed = PostRecordSchema.safeParse(data);
    if (!parsed.success) {
      say(`invalid record file ${file.path}`);
      continue;
    }
    records.push({ file, record: parsed.data, stem: recordStem(parsed.data) });
  }
  return records;
}

export type Raise = (what: string, input: EnsureIssue) => Promise<void>;
export type Say = (line: string) => void;

/** Opens or finds one issue; `onNew` hears about each new one. In a dry run nothing is written. */
export function makeRaise(d: Pick<DailyDeps, "gh" | "dryRun">, say: Say, onNew: () => void): Raise {
  return async (what, input) => {
    say(`${what}: ${d.dryRun ? "would open" : "alert"} "${input.title}"`);
    if (d.dryRun) return;
    const result = await ensureIssue(d.gh, input);
    if (result.created) onNew();
  };
}

/** The `POST_TIMEZONE` date of the daily marker (PST-11, PST-23). */
export const dailyDate = (now: Date): string => localDate(now, POST_TIMEZONE);

export async function runDaily(deps: DailyDeps): Promise<DailyReport> {
  const report: DailyReport = { lines: [], opened: 0, errors: 0 };
  const say = (line: string): void => {
    report.lines.push(line);
    deps.out(line);
  };
  const d = deps;

  const records = parseRecords(d.files, say);
  const raise = makeRaise(d, say, () => {
    report.opened++;
  });

  // PST-11: a step that succeeded is marked with today's date (a step name and a date). The
  // scheduler's pass runs only unmarked steps; the daily job runs every step, except a token
  // check that is marked (no second token refresh a day). A step that errors, or is skipped for
  // a missing secret, stays unmarked.
  const today = dailyDate(d.now);
  const marks: Marks = { today, done: new Set(), ran: new Set() };
  if (!d.dryRun) {
    const stored = (await d.store.readTokens().catch(() => null))?.steps_on ?? {};
    for (const [name, date] of Object.entries(stored)) if (date === today) marks.done.add(name);
  }

  // Always (idempotent, cheap): the reconcile of PST-11. Then the once-a-day steps (PST-23).
  const steps: [string, () => Promise<void>][] = d.fromScheduler
    ? []
    : [
        [
          "reminders",
          async () => {
            report.opened += (await reconcileReminders({ ...d, probe: null }, records, say)).opened;
          },
        ],
        ["cancelled-runs", () => cancelledRuns(d, say, raise)],
      ];
  const once: [string, () => Promise<void>][] = [
    ["missed-slots", () => missedSlots(d, records, report, say)],
    ["cron-coverage", () => cronCoverage(d, records, say)],
    ["trust", () => trustChecks(d, say, raise)],
    ["verification", () => verification(d, records, say, raise)],
    ["tiktok-status", () => tiktokStatus(d, records, report, say)],
  ];
  if (!d.fromScheduler) once.push(["unmerged-records", () => unmerged(d, say)]);
  if (!TOKEN_STEPS.every((k) => marks.done.has(k))) {
    steps.push(["tokens", () => tokenChecks(d, report, say, raise, marks)]);
  }
  for (const step of once) {
    if (d.fromScheduler && marks.done.has(step[0])) say(`${step[0]}: already ran today`);
    else steps.push(step);
  }
  if (!d.dryRun) steps.push(["daily-marker", () => markDailyDone(d, marks)]);
  for (const [name, run] of steps) {
    const errorsBefore = report.errors;
    try {
      await run();
      if (once.some(([n]) => n === name) && report.errors === errorsBefore) marks.ran.add(name);
    } catch (error) {
      if (error instanceof StatePushError) {
        say(`${name}: state push failed, run stopped`);
        throw error;
      }
      const info = errorInfo(error);
      say(
        `${name}: error (http_status=${info.http_status ?? "none"}, code=${info.code ?? "none"})`,
      );
      report.errors++;
    }
  }
  return report;
}

const lines = (...parts: (string | null)[]): string => parts.filter((p) => p !== null).join("\n");

// --- a. token checks (PST-22.1, PST-22, PST-23) ----------------------------------------------

/** The token checks that are marked one by one: only a check that had its secrets counts as run. */
const TOKEN_STEPS = ["tokens:instagram", "tokens:youtube", "tokens:tiktok", "tokens:ops_pat"];

interface Marks {
  today: string;
  /** Steps that ran earlier today (read from the tokens file). */
  done: Set<string>;
  /** Steps that ran in this pass. */
  ran: Set<string>;
}

async function tokenChecks(
  d: DailyDeps,
  report: DailyReport,
  say: Say,
  raise: Raise,
  marks: Marks,
): Promise<void> {
  if (d.dryRun) {
    say("tokens: dry run, the platforms are not called");
    return;
  }
  const s = d.secrets;
  const previous = await d.store.readTokens();
  const tokens: PostTokens = {
    schema: 1,
    checked_on: d.now.toISOString().slice(0, 10),
    ...(previous?.instagram ? { instagram: previous.instagram } : {}),
    ...(previous?.youtube ? { youtube: previous.youtube } : {}),
    ...(previous?.tiktok ? { tiktok: previous.tiktok } : {}),
    ...(previous?.ops_pat ? { ops_pat: previous.ops_pat } : {}),
    ...(previous?.steps_on ? { steps_on: previous.steps_on } : {}),
  };
  const alertFor = (
    stem: string,
    platform: PostPlatform | "all",
    title: string,
    v: TokenVerdict,
    next: string,
  ) =>
    raise("tokens", {
      title: issueTitle("token-expiry", stem, platform),
      labels: ["token-expiry"],
      body: lines(`Token: ${title}`, ...v.problems.map((p) => `- ${p}`), `Next step: ${next}`),
    });

  // PST-24 (b): the alert of one token closes when that token's check passes again.
  const fixedFor = async (stem: string, platform: PostPlatform | "all", name: string) => {
    await closeIssueSafe(
      d.gh,
      {
        title: issueTitle("token-expiry", stem, platform),
        label: "token-expiry",
        comment: fixedComment(`the ${name} token check passes`, d.now),
      },
      say,
    );
  };

  // Instagram
  if (marks.done.has("tokens:instagram")) {
    say("tokens: Instagram already checked today");
  } else if (s.igAccessToken && s.metaAppId && s.metaAppSecret) {
    const v = await checkInstagramToken({
      fetch: d.fetch,
      accessToken: s.igAccessToken,
      appId: s.metaAppId,
      appSecret: s.metaAppSecret,
      now: d.now,
      warnDays: IG_TOKEN_WARN_DAYS,
      out: d.out,
    });
    if (v.unknown) {
      say("tokens: the Instagram token could not be checked now");
      report.errors++;
    } else {
      marks.ran.add("tokens:instagram");
      tokens.instagram = { ok: v.problems.length === 0, expires_on: v.expiresOn };
      say(`tokens: Instagram ${v.problems.length === 0 ? "ok" : "needs attention"}`);
      if (v.problems.length > 0) {
        await alertFor(
          "tokens",
          "instagram",
          "Instagram (IG_ACCESS_TOKEN)",
          v,
          "Make a new system-user token with only instagram_basic and instagram_content_publish in Meta Business settings, then replace the secret IG_ACCESS_TOKEN.",
        );
      } else {
        await fixedFor("tokens", "instagram", "Instagram");
      }
    }
  } else {
    say(
      "tokens: Instagram check skipped, IG_ACCESS_TOKEN, META_APP_ID or META_APP_SECRET is not set",
    );
    report.errors++;
  }

  // YouTube
  if (marks.done.has("tokens:youtube")) {
    say("tokens: YouTube already checked today");
  } else if (s.ytClientId && s.ytClientSecret && s.ytRefreshToken) {
    const v = await checkYoutubeToken({
      fetch: d.fetch,
      clientId: s.ytClientId,
      clientSecret: s.ytClientSecret,
      refreshToken: s.ytRefreshToken,
      out: d.out,
    });
    if (v.unknown) {
      say("tokens: the YouTube token could not be checked now");
      report.errors++;
    } else {
      marks.ran.add("tokens:youtube");
      tokens.youtube = { ok: v.problems.length === 0 };
      say(`tokens: YouTube ${v.problems.length === 0 ? "ok" : "needs attention"}`);
      if (v.problems.length > 0) {
        await alertFor(
          "tokens",
          "youtube",
          "YouTube (YT_REFRESH_TOKEN)",
          v,
          'Make a new refresh token by hand: open the Google OAuth Playground, tick "Use your own OAuth credentials" and enter YT_CLIENT_ID and YT_CLIENT_SECRET, select the scopes youtube.upload and youtube.readonly, authorize with the consent prompt, exchange the code, then replace the secret YT_REFRESH_TOKEN.',
        );
      } else {
        await fixedFor("tokens", "youtube", "YouTube");
      }
    }
  } else {
    say(
      "tokens: YouTube check skipped, YT_CLIENT_ID, YT_CLIENT_SECRET or YT_REFRESH_TOKEN is not set",
    );
    report.errors++;
  }

  // TikTok (PST-22.2): the refresh below also writes a rotated refresh token back to the secret.
  if (marks.done.has("tokens:tiktok")) {
    say("tokens: TikTok already checked today");
  } else if (s.tiktokClientKey && s.tiktokClientSecret && s.tiktokRefreshToken) {
    try {
      const session = await d.tiktok.session();
      const problems: string[] = [];
      if (!session.scopes.includes(TIKTOK_SCOPE)) {
        problems.push(`The TikTok token lacks the scope ${TIKTOK_SCOPE}.`);
      }
      const expiry =
        session.refreshExpiresInS === null
          ? null
          : new Date(d.now.getTime() + session.refreshExpiresInS * 1000);
      if (
        expiry !== null &&
        (expiry.getTime() - d.now.getTime()) / DAY_MS < TIKTOK_TOKEN_WARN_DAYS
      ) {
        problems.push(
          `The TikTok refresh token expires on ${expiry.toISOString().slice(0, 10)}, less than ${TIKTOK_TOKEN_WARN_DAYS} days away.`,
        );
      }
      marks.ran.add("tokens:tiktok");
      tokens.tiktok = {
        ok: problems.length === 0,
        expires_on: expiry?.toISOString().slice(0, 10) ?? null,
      };
      say(`tokens: TikTok ${problems.length === 0 ? "ok" : "needs attention"}`);
      if (problems.length > 0) {
        await alertFor(
          "tokens",
          "tiktok",
          "TikTok (TIKTOK_REFRESH_TOKEN)",
          { problems, expiresOn: tokens.tiktok.expires_on },
          "Authorize the TikTok app again by hand with the scope video.publish (the same steps as the first sign-in), then replace the secret TIKTOK_REFRESH_TOKEN.",
        );
      } else {
        await fixedFor("tokens", "tiktok", "TikTok");
      }
    } catch (error) {
      if (error instanceof SecretWriteError) {
        // PST-22.4: at once; the old refresh token may be invalid already.
        await raise("tokens", {
          title: issueTitle("token-expiry", tiktokSecretAlertStem, "tiktok"),
          labels: ["token-expiry"],
          body: tiktokSecretAlertBody(),
        });
        say("tokens: the rotated TikTok refresh token could not be saved");
        report.errors++;
      } else if (
        error instanceof ApiError &&
        error.http_status !== null &&
        error.http_status < 500
      ) {
        const problems = [
          `The TikTok refresh was refused (http_status=${error.http_status}, code=${error.code ?? "none"}).`,
        ];
        marks.ran.add("tokens:tiktok"); // a refusal is a verdict
        tokens.tiktok = { ok: false, expires_on: tokens.tiktok?.expires_on ?? null };
        say("tokens: TikTok needs attention");
        await alertFor(
          "tokens",
          "tiktok",
          "TikTok (TIKTOK_REFRESH_TOKEN)",
          { problems, expiresOn: null },
          "Authorize the TikTok app again by hand with the scope video.publish, then replace the secret TIKTOK_REFRESH_TOKEN.",
        );
      } else {
        say("tokens: the TikTok token could not be checked now");
        report.errors++;
      }
    }
  } else {
    say(
      "tokens: TikTok check skipped, TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET or TIKTOK_REFRESH_TOKEN is not set",
    );
  }

  // The secret-writing PAT
  if (marks.done.has("tokens:ops_pat")) {
    say("tokens: OPS_SECRETS_PAT already checked today");
  } else if (s.opsPat) {
    const v = await checkOpsPat({
      fetch: d.fetch,
      token: s.opsPat,
      repo: d.gh.repo,
      now: d.now,
      warnDays: OPS_PAT_WARN_DAYS,
      out: d.out,
    });
    if (v.unknown) {
      say("tokens: OPS_SECRETS_PAT could not be checked now");
      report.errors++;
    } else {
      marks.ran.add("tokens:ops_pat");
      tokens.ops_pat = { expires_on: v.expiresOn };
      say(`tokens: OPS_SECRETS_PAT ${v.problems.length === 0 ? "ok" : "needs attention"}`);
      if (v.problems.length > 0) {
        await alertFor(
          "ops-secrets-pat",
          "all",
          "OPS_SECRETS_PAT",
          v,
          "Make a new fine-grained token with Secrets read and write on the ops repository only, then replace the secret OPS_SECRETS_PAT.",
        );
      } else {
        await fixedFor("ops-secrets-pat", "all", "OPS_SECRETS_PAT");
      }
    }
  } else {
    say("tokens: OPS_SECRETS_PAT is not set, its expiry check is skipped");
  }

  if (![...marks.ran].some((k) => k.startsWith("tokens:"))) return; // nothing was checked
  await d.store.writeTokens(tokens);
  await d.store.commitAndPush("chore(posts-state): token expiry dates");
}

// --- b + c. missed slots (PST-12) and no publish on a post day (T18) --------------------------

type Outcome = { platform: PostPlatform; entry: StateEntry; alert: string | null; next: string };

async function missedSlots(
  d: DailyDeps,
  records: Rec[],
  report: DailyReport,
  say: Say,
): Promise<void> {
  let wrote = false;
  for (const { record, stem } of records) {
    if (record.ai_label) continue;
    if (slotState(record, d.now) !== "missed") continue;
    let state: PostState = (await d.store.read(stem)) ?? emptyState();
    const outcomes: Outcome[] = [];
    let errored = false;
    for (const platform of AUTOMATIC_PLATFORMS) {
      if (!record.platforms[platform]) continue;
      const status = effectiveStatus(record, state, platform);
      if (status !== "ready" && status !== "queued") continue;
      const cur: StateEntry | null = state.platforms[platform] ?? null;
      const log = (text: string): void => say(`${stem} ${platform}: ${text}`);
      if (d.dryRun) {
        log("window ended, would be skipped or recorded");
        continue;
      }
      const base = cur ?? blank();
      if (cur?.status === "queued" && cur.platform_id) {
        // PST-13: a queued post may already be public; ask before any verdict.
        let pub: { url: string | null } | null;
        try {
          pub = await isPublic(d, platform, cur.platform_id);
        } catch (error) {
          // Unknown outcome: the entry stays queued and the next run asks again.
          const info = errorInfo(error);
          log(
            `status unknown (http_status=${info.http_status ?? "none"}, code=${info.code ?? "none"}), left queued`,
          );
          report.errors++;
          errored = true;
          continue;
        }
        if (pub) {
          log("was already public, recorded as published");
          outcomes.push({
            platform,
            entry: {
              ...base,
              status: "published",
              url: pub.url,
              published_at: d.now.toISOString(),
              error: null,
            },
            alert: null,
            next: "",
          });
        } else {
          // PST-14a: the upload exists but is not public; never "skipped", the person checks it.
          log("has an id but is not public, set to failed");
          const alertText: Record<string, string> = {
            youtube: "The video was uploaded but is not public, and the window ended.",
            instagram:
              "The Instagram container was created but is not published, and the window ended.",
            tiktok: "The TikTok upload has an id but it is not complete, and the window ended.",
          };
          const nextText: Record<string, string> = {
            youtube: "Check YouTube Studio for this video. A new time needs a new record.",
            instagram: "Check the Instagram app for this post. A new time needs a new record.",
            tiktok: "Check the TikTok app for this post. A new time needs a new record.",
          };
          outcomes.push({
            platform,
            entry: { ...base, status: "failed", error: { http_status: null, code: "not_public" } },
            alert: alertText[platform] ?? null,
            next: nextText[platform] ?? "",
          });
        }
        continue;
      }
      if (platform === "youtube" && cur?.status === "queued") {
        log("queued without a video id, set to failed");
        outcomes.push({
          platform,
          entry: { ...base, status: "failed", error: { http_status: null, code: "no_video_id" } },
          alert: "The upload started but no video id was stored, and the window ended.",
          next: "Check YouTube Studio for this video. A new time needs a new record.",
        });
        continue;
      }
      log("window ended, set to skipped");
      outcomes.push({
        platform,
        entry: { ...base, status: "skipped" },
        alert: "Not published inside the window. It is skipped and never published late.",
        next: "A new time needs a new record.",
      });
    }
    if (outcomes.length === 0) continue;
    for (const o of outcomes)
      state = { ...state, platforms: { ...state.platforms, [o.platform]: o.entry } };
    // T18: when no platform ends published or failed, ONE combined alert replaces the per-platform ones.
    const nothingDone =
      !errored &&
      !Object.values(state.platforms).some(
        (p) => p && (p.status === "published" || p.status === "failed"),
      );
    let combined: number | null = null;
    if (nothingDone) {
      const result = await ensureIssue(d.gh, {
        title: `${stem}: nothing was published for this post day`,
        labels: ["post-alert"],
        once: true,
        body: alertBody({
          record,
          platform: "all",
          what: `The window ended and no platform was published (${outcomes.map((o) => o.platform).join(", ")} set to skipped). The scheduler probably did not run (a late or dropped GitHub schedule).`,
          next: "Check the posts-publish runs of that day. The slot cannot be published late: move the record to a new date in a new PR (P11).",
        }),
      });
      if (result.created) report.opened++;
      combined = result.number;
    }
    for (const o of outcomes) {
      let issue: number | null = combined;
      if (combined === null && o.alert !== null) {
        const before = (await d.gh.listOpenIssues()).length;
        issue = await upsertIssue(d.gh, {
          kind: "post-alert",
          stem,
          platform: o.platform,
          body: alertBody({ record, platform: o.platform, what: o.alert, next: o.next }),
        });
        if ((await d.gh.listOpenIssues()).length > before) report.opened++;
      }
      state = { ...state, platforms: { ...state.platforms, [o.platform]: { ...o.entry, issue } } };
      if (o.entry.status === "published") await closePublishedAlert(d, stem, o.platform, say);
    }
    await d.store.write(stem, state);
    wrote = true;
  }
  if (wrote) await d.store.commitAndPush("chore(posts-state): missed slots");
}

/** PST-24 (a): the failed-upload alert of a platform closes when it is published. */
async function closePublishedAlert(
  d: DailyDeps,
  stem: string,
  platform: PostPlatform,
  say: Say,
): Promise<void> {
  if (d.dryRun) return;
  await closeIssueSafe(
    d.gh,
    {
      title: issueTitle("post-alert", stem, platform),
      label: "post-alert",
      comment: fixedComment(`the ${platform} post is published`, d.now),
    },
    say,
  );
}

async function isPublic(
  d: DailyDeps,
  platform: PostPlatform,
  id: string,
): Promise<{ url: string | null } | null> {
  if (platform === "instagram") {
    return (await d.instagram.containerStatus(id)) === "PUBLISHED" ? { url: null } : null;
  }
  if (platform === "tiktok") {
    const token = (await d.tiktok.session()).accessToken;
    // Private posts have no URL; the tiktok-status step fills it when TikTok reports a public id.
    return tiktokOutcome(await d.tiktok.publishStatus(token, id)).kind === "published"
      ? { url: null }
      : null;
  }
  const token = mask(await d.youtube.accessToken(), d.out);
  const status = await d.youtube.videoStatus(token, id);
  return status?.privacyStatus === "public" && !status.rejected
    ? { url: `https://www.youtube.com/shorts/${id}` }
    : null;
}

// --- d. cron coverage (PST-23, PST-11) ---------------------------------------------------------

async function cronCoverage(d: DailyDeps, records: readonly Rec[], say: Say): Promise<void> {
  // P15: the crons are for `POST_TIME` only. When records are still to come and none is at
  // `POST_TIME`, a slot at another time is started by the scheduled tasks (T17): nothing to cover.
  const upcoming = records.filter(({ record }) => slotState(record, d.now) !== "missed");
  if (upcoming.length > 0 && !upcoming.some(({ record }) => record.time === d.postTime)) {
    say("cron-coverage: not needed, the next records are not at POST_TIME");
    return;
  }
  const expected = cronLines(d.postTime, POST_TIMEZONE, POST_DAYS, d.now);
  const found = d.workflowText === null ? null : extractCronLines(d.workflowText);
  const norm = (list: readonly string[]): string => [...list].sort().join("\n");
  if (found !== null && norm(found) === norm(expected)) {
    say("cron-coverage: ok");
    // PST-24 (c): the alert closes once the cron lines cover the next slot again.
    if (!d.dryRun) {
      await closeIssueSafe(
        d.gh,
        {
          title: issueTitle("post-alert", "ops-cron-lines", "all"),
          label: "post-alert",
          comment: fixedComment("the cron lines cover the next slot", d.now),
        },
        say,
      );
    }
    return;
  }
  say("cron-coverage: the cron lines do not match the expected ones");
  if (d.dryRun) return;
  await upsertIssue(d.gh, {
    kind: "post-alert",
    stem: "ops-cron-lines",
    platform: "all",
    body: lines(
      `File: ${SCHEDULER_WORKFLOW}`,
      found === null ? "The file was not found." : `Found: ${found.join(" | ") || "no cron line"}`,
      `Expected for POST_TIME ${d.postTime} ${POST_TIMEZONE}: ${expected.join(" | ")}`,
      "Next step: change the cron lines of the scheduler workflow through a PR titled `ops-workflow:`.",
    ),
  });
}

// --- e. trust checks (PST-33) ------------------------------------------------------------------

async function trustChecks(d: DailyDeps, say: Say, raise: Raise): Promise<void> {
  const since = new Date(d.now.getTime() - TRUST_LOOKBACK_DAYS * DAY_MS).toISOString();
  // (a) a commit on main under .github/workflows/ that is not the merge commit of a merged PR
  for (const sha of await d.gh.listCommitsOfPath(".github/workflows", "main", since)) {
    const pulls = await d.gh.pullsOfCommit(sha);
    if (pulls.some((p) => p.merged_at !== null && p.merge_commit_sha === sha)) continue;
    const files = (await d.gh.commitFiles(sha)).filter((f) => f.startsWith(WORKFLOWS_DIR));
    await raise("trust", {
      title: issueTitle("ops-security", `workflow-push-${sha.slice(0, 7)}`, "all"),
      labels: ["ops-security"],
      once: true,
      body: lines(
        "A file under .github/workflows/ on main was changed by a commit that is not the merge commit of a merged PR.",
        `File: ${files.join(", ") || "(not listed)"}`,
        `Commit: ${sha}`,
        "Next step: check that you made this change. If not, treat every secret as exposed (PST-32).",
      ),
    });
  }
  // (b) another branch with workflow changes, unless it is the head of an open ops-workflow: PR
  const open = await d.gh.listOpenPulls();
  for (const branch of await d.gh.listBranches()) {
    if (branch.name === "main") continue;
    const listed = (await d.gh.compareFiles("main", branch.name)).filter((f) =>
      f.startsWith(WORKFLOWS_DIR),
    );
    // A squash-merged branch that was not deleted lists files that are equal to main now.
    const files: string[] = [];
    for (const file of listed) {
      if ((await d.gh.fileSha(file, branch.name)) !== (await d.gh.fileSha(file, "main"))) {
        files.push(file);
      }
    }
    if (files.length === 0) continue;
    const pr = open.find((p) => p.head_ref === branch.name && p.title.startsWith("ops-workflow:"));
    if (pr) {
      await raise("trust", {
        title: issueTitle("ops-security", `ops-workflow-pr-${pr.number}`, "all"),
        labels: ["ops-security"],
        once: true,
        body: lines(
          "Low priority notice.",
          `The open PR #${pr.number} (title starts with ops-workflow:) changes workflow files: ${files.join(", ")}.`,
          "Next step: review it as a security change before merging (PST-32).",
        ),
      });
      continue;
    }
    await raise("trust", {
      title: issueTitle("ops-security", `workflow-branch-${branch.sha.slice(0, 7)}`, "all"),
      labels: ["ops-security"],
      once: true,
      body: lines(
        `The branch ${branch.name} changes workflow files compared with main, and no open ops-workflow: PR has it as its head.`,
        `File: ${files.join(", ")}`,
        `Commit: ${branch.sha}`,
        "Next step: delete the branch, or open an ops-workflow: PR for it. A workflow on any branch can read the repository secrets (T3).",
      ),
    });
  }
  say("trust: checked");
}

// --- f. cancelled runs (PST-11) ----------------------------------------------------------------

export async function cancelledRuns(
  d: Pick<DailyDeps, "gh" | "now">,
  say: Say,
  raise: Raise,
): Promise<void> {
  const oldest = d.now.getTime() - CANCELLED_LOOKBACK_DAYS * DAY_MS;
  for (const file of WATCHED_WORKFLOWS) {
    for (const run of await d.gh.listWorkflowRuns(file)) {
      if (run.conclusion !== "cancelled") continue;
      if (new Date(run.created_at).getTime() < oldest) continue;
      await raise("runs", {
        title: issueTitle("post-alert", `run-${run.id}`, "all"),
        labels: ["post-alert"],
        once: true,
        body: lines(
          `Run id: ${run.id}`,
          `Workflow: ${file}`,
          `Started: ${run.created_at}`,
          "This run was cancelled (GitHub keeps one pending run per concurrency group). Its work may be missing.",
          "Next step: check that the post of that day went out; the next runs reconcile the rest.",
        ),
      });
    }
  }
  say("runs: checked");
}

/** PST-11: records the steps that ran in this pass for today (names and a date, no value). */
async function markDailyDone(d: DailyDeps, marks: Marks): Promise<void> {
  if (marks.ran.size === 0) return;
  let previous: PostTokens | null;
  try {
    previous = await d.store.readTokens();
  } catch {
    // An unreadable tokens file is left as it is: no marker, no rewrite (the steps run again).
    throw new Error("tokens.json cannot be read, the daily marker was not written");
  }
  const base: PostTokens = previous ?? { schema: 1, checked_on: d.now.toISOString().slice(0, 10) };
  const steps_on: Record<string, string> = {};
  for (const name of [...marks.done, ...marks.ran]) steps_on[name] = marks.today;
  const same = JSON.stringify(previous?.steps_on ?? {}) === JSON.stringify(steps_on);
  if (same) return;
  await d.store.writeTokens({ ...base, steps_on });
  await d.store.commitAndPush("chore(posts-state): daily steps done");
}

// --- g. verification and Content ID (PST-19, #270 part) ----------------------------------------

async function verification(d: DailyDeps, records: Rec[], say: Say, raise: Raise): Promise<void> {
  let wrote = false;
  for (const { record, stem } of records) {
    const state = await d.store.read(stem);
    if (!state) continue;
    const yt = state.platforms.youtube;
    if (yt?.status === "published" && yt.published_at) {
      const published = localDate(new Date(yt.published_at), record.timezone);
      const yesterday = localDate(new Date(d.now.getTime() - DAY_MS), record.timezone);
      const oldest = localDate(new Date(d.now.getTime() - 7 * DAY_MS), record.timezone);
      if (published <= yesterday && published >= oldest) {
        await raise(stem, {
          title: `Check Content ID claims in Studio for ${stem}`,
          labels: ["post-reminder"],
          once: true,
          body: lines(
            `Post: ${stem}`,
            yt.url ? `Video: ${yt.url}` : null,
            "Open YouTube Studio, Content, and check this video for Content ID claims or copyright notices. Close this issue when it is clear.",
          ),
        });
      }
    }
    const ig = state.platforms.instagram;
    if (ig?.status === "published" && ig.url === null && ig.platform_id) {
      if (d.dryRun) {
        say(`${stem} instagram: would try to read the permalink`);
        continue;
      }
      const url = await d.instagram.permalink(ig.platform_id).catch(() => null);
      if (url) {
        await d.store.write(stem, {
          ...state,
          platforms: { ...state.platforms, instagram: { ...ig, url } },
        });
        wrote = true;
        say(`${stem} instagram: permalink recorded`);
      } else {
        await raise(stem, {
          title: `Instagram permalink for ${stem}`,
          labels: ["post-reminder"],
          once: true,
          body: lines(
            `Post: ${stem}`,
            "The post is published, but the API did not give its permalink.",
            "Next step: open the post in the Instagram app, copy its link and paste it in this issue. Claude records it.",
          ),
        });
      }
    }
  }
  if (wrote) await d.store.commitAndPush("chore(posts-state): instagram permalinks");
}

// --- h. records still open at post time (T18) --------------------------------------------------

async function unmerged(d: DailyDeps, say: Say): Promise<void> {
  await runAutoMerge({
    gh: d.gh,
    now: d.now,
    dryRun: d.dryRun,
    runId: "0",
    out: say,
    alertOnly: true,
  });
}

// --- i. TikTok status (PST-16, PST-19) -----------------------------------------------------------

/**
 * Polls TikTok for a post that is not final: a `queued` one with a publish id, or a `published`
 * private one without a URL (until `TIKTOK_URL_LOOKBACK_DAYS`). `PUBLISH_COMPLETE` publishes the
 * state and opens the "make it public" reminder; a public post id fills the URL and closes it.
 */
async function tiktokStatus(
  d: DailyDeps,
  records: Rec[],
  report: DailyReport,
  say: Say,
): Promise<void> {
  const oldest = d.now.getTime() - TIKTOK_URL_LOOKBACK_DAYS * DAY_MS;
  let wrote = false;
  for (const { record, stem } of records) {
    const state = await d.store.read(stem);
    const tt = state?.platforms.tiktok;
    if (!state || !tt?.platform_id) continue;
    const queued = tt.status === "queued";
    const noUrl =
      tt.status === "published" &&
      tt.url === null &&
      tt.published_at !== null &&
      new Date(tt.published_at).getTime() >= oldest;
    if (!queued && !noUrl) continue;
    if (d.dryRun) {
      say(`${stem} tiktok: would ask TikTok for the status`);
      continue;
    }
    let token: string;
    let outcome: ReturnType<typeof tiktokOutcome>;
    try {
      token = (await d.tiktok.session()).accessToken;
      outcome = tiktokOutcome(await d.tiktok.publishStatus(token, tt.platform_id));
    } catch (error) {
      if (error instanceof StatePushError) throw error;
      const info = errorInfo(error);
      say(
        `${stem} tiktok: status unknown (http_status=${info.http_status ?? "none"}, code=${info.code ?? "none"})`,
      );
      if (!(error instanceof ApiError && error.code === "not_configured")) report.errors++;
      continue;
    }
    const write = async (entry: typeof tt, note: string): Promise<void> => {
      await d.store.write(stem, { ...state, platforms: { ...state.platforms, tiktok: entry } });
      wrote = true;
      say(`${stem} tiktok: ${note}`);
    };
    if (outcome.kind === "failed") {
      if (queued) {
        // Same alert as the scheduler's (one open issue per stem, platform and kind).
        const issue = await upsertIssue(d.gh, {
          kind: "post-alert",
          stem,
          platform: "tiktok",
          body: alertBody({
            record,
            platform: "tiktok",
            what: "TikTok could not publish the video.",
            httpStatus: 200,
            code: outcome.code,
            next: "Nothing is public. Check the TikTok app; a new time needs a new record.",
          }),
        });
        await write(
          { ...tt, status: "failed", issue, error: { http_status: 200, code: outcome.code } },
          "failed",
        );
      }
      continue;
    }
    if (outcome.kind === "pending") continue;
    let url: string | null = null;
    if (outcome.publicPostId !== null) {
      try {
        url = tiktokUrl((await d.tiktok.creatorInfo(token)).username, outcome.publicPostId);
      } catch {
        // the URL is filled by a later run
      }
    }
    if (url === null) {
      const issue =
        queued || tt.issue === null ? await ensureTiktokReminder(d.gh, record, stem) : tt.issue;
      if (queued || issue !== tt.issue) {
        await write(
          {
            ...tt,
            status: "published",
            issue,
            published_at: tt.published_at ?? d.now.toISOString(),
            error: null,
          },
          "published (private), reminder to make it public",
        );
        if (queued) await closePublishedAlert(d, stem, "tiktok", say);
      }
      continue;
    }
    await write(
      {
        ...tt,
        status: "published",
        url,
        published_at: tt.published_at ?? d.now.toISOString(),
        error: null,
      },
      "public URL recorded",
    );
    await closePublishedAlert(d, stem, "tiktok", say);
    await closeTiktokReminder(d.gh, record.slug, url);
  }
  if (wrote) await d.store.commitAndPush("chore(posts-state): tiktok status");
}
