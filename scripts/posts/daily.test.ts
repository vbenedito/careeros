import { beforeEach, describe, expect, it } from "vitest";
import {
  cronLines,
  POST_DAYS,
  POST_TIMEZONE,
  type PostPlatform,
  type PostRecord,
} from "../../packages/shared/src/posts.ts";
import { type DailyDeps, type DailyReport, extractCronLines, runDaily } from "./daily.ts";
import type { PullInfo } from "./github.ts";
import { ApiError } from "./mask.ts";
import { MemoryStateStore } from "./state.ts";
import {
  FakeGitHub,
  FakeInstagram,
  FakeTiktok,
  FakeYoutube,
  makeRecord,
  makeTiktokRecord,
  must,
  RECORD_PATH,
  recordFile,
  STEM,
  secretWriteFailure,
} from "./testkit.ts";

/** Friday 2026-11-27 12:00 UTC: the Thursday slot (22:00 UTC) ended 14 h ago, local date 27th, 09:00. */
const NOW = new Date("2026-11-27T12:00:00Z");
const DAY = 86_400_000;

const KEYS = {
  ig: "IGTOKEN-SECRET-123",
  appId: "META-APP-ID-111",
  appSecret: "META-APP-SECRET-222",
  ytClient: "YT-CLIENT-SECRET-333",
  ytRefresh: "YT-REFRESH-SECRET-444",
  ytAccess: "YT-ACCESS-FROM-REFRESH-555",
  pat: "OPS-PAT-SECRET-666",
};

/** A network that answers Meta, Google and the PAT call; nothing leaves the process. */
class StubNet {
  calls: { url: string; auth: string | null; method: string }[] = [];
  ig: { status: number; body: unknown } = {
    status: 200,
    body: {
      data: {
        is_valid: true,
        expires_at: 0,
        data_access_expires_at: 0,
        type: "SYSTEM_USER",
        scopes: ["instagram_basic", "instagram_content_publish"],
      },
    },
  };
  refresh: { status: number; scope: string } = {
    status: 200,
    scope:
      "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
  };
  channelsStatus = 200;
  patStatus = 200;
  patHeader: string | null = null;

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    this.calls.push({ url, auth: headers.get("authorization"), method: init?.method ?? "GET" });
    if (url.startsWith("https://graph.facebook.com/v23.0/debug_token")) {
      return Response.json(this.ig.body, { status: this.ig.status });
    }
    if (url === "https://oauth2.googleapis.com/token") {
      if (this.refresh.status !== 200) {
        return Response.json({ error: "invalid_grant" }, { status: this.refresh.status });
      }
      return Response.json({ access_token: KEYS.ytAccess, scope: this.refresh.scope });
    }
    if (url.startsWith("https://www.googleapis.com/youtube/v3/channels")) {
      return new Response("{}", { status: this.channelsStatus });
    }
    if (url.includes("/actions/secrets/public-key")) {
      return new Response("{}", {
        status: this.patStatus,
        headers: this.patHeader ? { "github-authentication-token-expiration": this.patHeader } : {},
      });
    }
    throw new Error("unexpected url");
  };
}

let gh: FakeGitHub;
let store: MemoryStateStore;
let ig: FakeInstagram;
let yt: FakeYoutube;
let tt: FakeTiktok;
let net: StubNet;
let log: string[];
/** PST-15: AI-label platforms for the tests of the reminder fallback (POSTS_AI_LABEL_PLATFORMS). */
let labelApi: PostPlatform[] | null = null;

beforeEach(() => {
  gh = new FakeGitHub();
  store = new MemoryStateStore();
  ig = new FakeInstagram();
  yt = new FakeYoutube();
  tt = new FakeTiktok();
  net = new StubNet();
  log = [];
  labelApi = null;
});

const goodWorkflow = (now = NOW): string =>
  [
    "on:",
    "  schedule:",
    ...cronLines("19:00", POST_TIMEZONE, POST_DAYS, now).map((c) => `    - cron: "${c}"`),
  ].join("\n");

const run = (
  over: Partial<DailyDeps> = {},
  record: PostRecord | null = null,
): Promise<DailyReport> =>
  runDaily({
    gh,
    store,
    instagram: ig,
    youtube: yt,
    tiktok: tt,
    approverLogin: "github-actions[bot]",
    fetch: net.fetch,
    files: record ? [recordFile(record)] : [],
    workflowText: goodWorkflow(),
    now: NOW,
    postTime: "19:00",
    secrets: {
      igAccessToken: KEYS.ig,
      metaAppId: KEYS.appId,
      metaAppSecret: KEYS.appSecret,
      ytClientId: "yt-client-id",
      ytClientSecret: KEYS.ytClient,
      ytRefreshToken: KEYS.ytRefresh,
    },
    dryRun: false,
    out: (line) => log.push(line),
    ...(labelApi ? { aiLabelPlatforms: labelApi } : {}),
    ...over,
  });

const DAILY_STEPS = [
  "cron-coverage",
  "missed-slots",
  "tiktok-status",
  "tokens:instagram",
  "tokens:youtube",
  "trust",
  "unmerged-records",
  "verification",
];
/** Every step that ran with the secrets of `run()` (no TikTok and no PAT secret there). */
const ALL_STEPS_ON = Object.fromEntries(DAILY_STEPS.map((k) => [k, "2026-11-27"]));
const stepsOn = (): Record<string, string> => JSON.parse(store.tokensText ?? "{}").steps_on ?? {};

const titles = (): string[] => gh.issues.map((i) => i.title);
const published = (iso: string) => ({
  status: "published" as const,
  attempts: 1,
  platform_id: "id-1",
  url: null,
  published_at: iso,
  issue: null,
  error: null,
  metrics: null,
});

/** An Instagram-only record: YouTube posts automatically even with `ai_label: true` (PST-15). */
const igOnly = (over: Partial<PostRecord> = {}): PostRecord => {
  const base = makeRecord();
  return { ...base, ...over, platforms: { instagram: must(base.platforms.instagram) } };
};

describe("PST-22.1 Instagram token check", () => {
  it("PST-22.1 a valid token without expiry opens nothing, uses the app token as Bearer, and writes dates only", async () => {
    const report = await run();
    expect(report.errors).toBe(0);
    expect(gh.issues).toEqual([]);
    const call = must(net.calls.find((c) => c.url.includes("debug_token")));
    expect(call.auth).toBe(`Bearer ${KEYS.appId}|${KEYS.appSecret}`);
    expect(call.url).toContain("input_token=");
    expect(JSON.parse(store.tokensText ?? "{}")).toEqual({
      schema: 1,
      checked_on: "2026-11-27",
      steps_on: ALL_STEPS_ON,
      instagram: { ok: true, expires_on: null },
      youtube: { ok: true },
    });
  });
  it("PST-22.1 an invalid token, an expiry within IG_TOKEN_WARN_DAYS and a missing permission each alert once", async () => {
    const soon = Math.floor((NOW.getTime() + 5 * DAY) / 1000);
    net.ig.body = { data: { is_valid: false, expires_at: soon, scopes: ["instagram_basic"] } };
    await run();
    await run();
    const issue = must(gh.issues.find((i) => i.labels.includes("token-expiry")));
    expect(gh.issues).toHaveLength(1);
    expect(issue.body).toContain("no longer valid");
    expect(issue.body).toContain("2026-12-02");
    expect(issue.body).toContain("instagram_content_publish");
    expect(issue.body).toContain("IG_ACCESS_TOKEN");
  });
  it("PST-22.1 an expiry date far away is stored but does not alert", async () => {
    const far = Math.floor((NOW.getTime() + 60 * DAY) / 1000);
    net.ig.body = {
      data: { is_valid: true, expires_at: far, scopes: ["instagram_content_publish"] },
    };
    await run();
    expect(gh.issues).toEqual([]);
    expect(JSON.parse(store.tokensText ?? "{}").instagram.expires_on).toBe("2027-01-26");
  });
  it("PST-22.1 a refused debug_token (400) alerts with status and code, never a body", async () => {
    net.ig = { status: 400, body: { error: { code: 190, message: "secret text" } } };
    await run();
    const issue = must(gh.issues[0]);
    expect(issue.body).toContain("http_status=400, code=190");
    expect(issue.body).not.toContain("secret text");
  });
  it("PST-22.1 a server error is no verdict: counted as an error, no alert", async () => {
    net.ig = { status: 503, body: {} };
    const report = await run();
    expect(report.errors).toBe(1);
    expect(gh.issues).toEqual([]);
  });
});

describe("PST-22 YouTube token check", () => {
  it("PST-22 a missing scope opens a token-expiry alert with the manual steps", async () => {
    net.refresh.scope = "https://www.googleapis.com/auth/youtube.upload";
    await run();
    const issue = must(gh.issues.find((i) => i.title.includes("(youtube)")));
    expect(issue.labels).toEqual(["token-expiry"]);
    expect(issue.body).toContain("youtube.readonly");
    expect(issue.body).toContain("OAuth Playground");
    expect(issue.body).toContain("consent prompt");
  });
  it("PST-22 a refused refresh and a channels.list that is not 200 alert", async () => {
    net.refresh.status = 400;
    await run();
    expect(must(gh.issues[0]).body).toContain("http_status=400, code=invalid_grant");
    gh.issues = [];
    store.tokensText = null; // a new day: the once-a-day steps run again (PST-11)
    net.refresh.status = 200;
    net.channelsStatus = 403;
    await run();
    expect(must(gh.issues[0]).body).toContain("channels.list answered http_status=403");
  });
});

describe("PST-23 the PAT expiry", () => {
  it("PST-23 reads the expiry from the response header and warns under OPS_PAT_WARN_DAYS", async () => {
    net.patHeader = "2026-12-05 10:00:00 UTC";
    await run({ secrets: { ...secretsAll(), opsPat: KEYS.pat } });
    const issue = must(gh.issues.find((i) => i.title.includes("ops-secrets-pat")));
    expect(issue.body).toContain("2026-12-05");
    expect(JSON.parse(store.tokensText ?? "{}").ops_pat).toEqual({ expires_on: "2026-12-05" });
    const call = must(net.calls.find((c) => c.url.includes("public-key")));
    expect(call.auth).toBe(`Bearer ${KEYS.pat}`);
  });
  it("PST-23 a far expiry is only stored; an unset PAT is skipped with a log line", async () => {
    net.patHeader = "2027-03-01 10:00:00 UTC";
    await run({ secrets: { ...secretsAll(), opsPat: KEYS.pat } });
    expect(gh.issues).toEqual([]);
    log = [];
    store.tokensText = null; // a new day: the once-a-day steps run again (PST-11)
    const report = await run();
    expect(log.join("\n")).toContain("OPS_SECRETS_PAT is not set");
    expect(report.errors).toBe(0);
  });
});

const secretsAll = () => ({
  igAccessToken: KEYS.ig,
  metaAppId: KEYS.appId,
  metaAppSecret: KEYS.appSecret,
  ytClientId: "yt-client-id",
  ytClientSecret: KEYS.ytClient,
  ytRefreshToken: KEYS.ytRefresh,
});

describe("PST-12 missed slots (daily)", () => {
  it("PST-12 a merged record whose window ended unpublished gets skipped and ONE combined alert, once", async () => {
    await run({}, makeRecord({ date: "2026-11-24" }));
    const state = must(await store.read("2026-11-24-restart-after-gap"));
    expect(state.platforms.instagram?.status).toBe("skipped");
    expect(state.platforms.youtube?.status).toBe("skipped");
    expect(gh.issues).toHaveLength(1);
    expect(must(gh.issues[0]).title).toBe(
      "2026-11-24-restart-after-gap: nothing was published for this post day",
    );
    expect(must(state.platforms.instagram).issue).toBe(must(gh.issues[0]).number);
    const writes = gh.writes.length;
    await run({}, makeRecord({ date: "2026-11-24" }));
    expect(gh.writes).toHaveLength(writes);
  });
  it("PST-12 P15 a 12:00 record is swept after 13:30, not before", async () => {
    const noon = makeRecord({ date: "2026-11-27", time: "12:00" });
    const key = "2026-11-27-restart-after-gap";
    await run({ now: new Date("2026-11-27T16:30:00Z") }, noon); // 13:30 São Paulo: still inside
    expect(await store.read(key)).toBeNull();
    expect(gh.issues).toEqual([]);
    await run({ now: new Date("2026-11-27T16:31:00Z") }, noon); // 13:31
    expect((await store.read(key))?.platforms.instagram?.status).toBe("skipped");
    expect(gh.issues).toHaveLength(1);
  });
  it("PST-12 a slot of any age is swept", async () => {
    await run({}, makeRecord({ date: "2026-06-02" }));
    expect((await store.read("2026-06-02-restart-after-gap"))?.platforms.instagram?.status).toBe(
      "skipped",
    );
  });
  it("PST-12 a queued post that is already public is recorded, not skipped", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          ...published("2026-11-26T22:05:00Z"),
          status: "queued",
          published_at: null,
          platform_id: "container-9",
        },
      },
    });
    ig.statuses.set("container-9", "PUBLISHED");
    await run({}, makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }));
    expect((await store.read(STEM))?.platforms.instagram?.status).toBe("published");
  });
  it("PST-13 a status check that fails leaves the entry queued and counts an error", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          ...published("2026-11-26T22:05:00Z"),
          status: "queued",
          published_at: null,
          platform_id: "container-9",
        },
      },
    });
    ig.containerStatus = async () => {
      throw new ApiError("Instagram", 500, null);
    };
    const report = await run(
      {},
      makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }),
    );
    expect(report.errors).toBe(1);
    expect((await store.read(STEM))?.platforms.instagram?.status).toBe("queued");
    expect(gh.issues).toEqual([]);
  });
  it("PST-14a a YouTube video with an id that is private becomes failed with a Studio alert, never skipped", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        youtube: {
          ...published("2026-11-26T22:05:00Z"),
          status: "queued",
          published_at: null,
          platform_id: "yt-1",
        },
      },
    });
    yt.privacy = "private";
    await run({}, makeRecord({ platforms: { youtube: must(makeRecord().platforms.youtube) } }));
    expect((await store.read(STEM))?.platforms.youtube?.status).toBe("failed");
    expect(must(gh.issues[0]).body).toContain("YouTube Studio");
  });
  it("PST-14a an Instagram container that is not published becomes failed with an alert, never skipped", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          ...published("2026-11-26T22:05:00Z"),
          status: "queued",
          published_at: null,
          platform_id: "container-9",
        },
      },
    });
    ig.statuses.set("container-9", "FINISHED");
    await run({}, makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }));
    expect((await store.read(STEM))?.platforms.instagram?.status).toBe("failed");
    expect(must(gh.issues[0]).body).toContain("Instagram app");
  });
  it("PST-12 YouTube queued without a video id becomes failed with a Studio alert, not skipped", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        youtube: {
          ...published("2026-11-26T22:05:00Z"),
          status: "queued",
          published_at: null,
          platform_id: null,
        },
      },
    });
    await run({}, makeRecord({ platforms: { youtube: must(makeRecord().platforms.youtube) } }));
    expect((await store.read(STEM))?.platforms.youtube?.status).toBe("failed");
    expect(gh.issues.some((i) => i.body.includes("YouTube Studio"))).toBe(true);
  });
  it("PST-12 a published, skipped or draft platform is left alone", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: { instagram: published("2026-11-26T22:05:00Z") },
    });
    await run({}, makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }));
    expect((await store.read(STEM))?.platforms.instagram?.status).toBe("published");
  });
});

describe("PST-23 no publish on a post day (T18)", () => {
  it("T18 PST-23 a record of yesterday with no platform state alerts once, and not again", async () => {
    await run({}, makeRecord());
    const notPublished = gh.issues.filter(
      (i) => i.title === `${STEM}: nothing was published for this post day`,
    );
    expect(notPublished).toHaveLength(1);
    expect(notPublished[0]?.labels).toEqual(["post-alert"]);
    // The owner closes it; the next run does not open it again.
    must(notPublished[0]).state = "closed";
    await run({}, makeRecord());
    expect(gh.issues.filter((i) => i.title.includes("nothing was published"))).toHaveLength(1);
  });
  it("T18 PST-23 a record with a published platform does not alert", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: { instagram: published("2026-11-26T22:05:00Z") },
    });
    await run({}, makeRecord());
    expect(gh.issues.some((i) => i.title.includes("nothing was published"))).toBe(false);
  });
  it("T18 PST-12 one missed day opens exactly one issue, also for an older record", async () => {
    await run({}, makeRecord({ date: "2026-11-24" }));
    expect(gh.issues).toHaveLength(1);
    expect(gh.issues.some((i) => i.title.startsWith("Post alert:"))).toBe(false);
  });
  it("T18 PST-12 when one platform ends failed, alerts are per platform, not combined", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        youtube: {
          ...published("2026-11-26T22:05:00Z"),
          status: "queued",
          published_at: null,
          platform_id: null,
        },
      },
    });
    await run({}, makeRecord());
    expect(gh.issues.some((i) => i.title.includes("nothing was published"))).toBe(false);
    expect(gh.issues.map((i) => i.title).sort()).toEqual([
      `Post alert: ${STEM} (instagram)`,
      `Post alert: ${STEM} (youtube)`,
    ]);
  });
});

describe("PST-23 cron coverage", () => {
  it("PST-11 PST-23 matching cron lines are fine", async () => {
    await run();
    expect(log.join("\n")).toContain("cron-coverage: ok");
    expect(gh.issues).toEqual([]);
  });
  it("acceptance 4: a changed timezone offset makes the check fail", async () => {
    // Lines made for UTC-2 (daylight saving back) no longer fit UTC-3.
    const shifted = cronLines(
      "19:00",
      "America/Sao_Paulo",
      POST_DAYS,
      new Date("2018-01-15T12:00:00Z"),
    );
    const text = shifted.map((c) => `    - cron: '${c}'`).join("\n");
    await run({ workflowText: text });
    const issue = must(gh.issues.find((i) => i.title.includes("ops-cron-lines")));
    expect(issue.labels).toEqual(["post-alert"]);
    expect(issue.body).toContain("Expected");
  });
  it("PST-23 P15 the cron lines are always checked: a 12:00 record changes nothing, good lines are fine", async () => {
    const noon = makeRecord({ date: "2026-11-27", time: "12:00" });
    await run({}, noon);
    expect(gh.issues.filter((i) => i.title.includes("ops-cron-lines"))).toEqual([]);
    expect(log.join("\n")).toContain("cron-coverage: ok");
  });
  it("PST-23 P15 broken 19:00 cron lines alert, with a 12:00 record, a 19:00 record or no record", async () => {
    const broken = 'on:\n  schedule:\n    - cron: "1 1 * * 1"';
    const cronIssues = () => gh.issues.filter((i) => i.title.includes("ops-cron-lines"));
    await run({ workflowText: broken }, makeRecord({ date: "2026-11-27", time: "12:00" }));
    expect(cronIssues()).toHaveLength(1);
    gh.issues = [];
    await run({ workflowText: broken }, makeRecord({ date: "2026-11-27" }));
    expect(cronIssues()).toHaveLength(1);
    gh.issues = [];
    await run({ workflowText: broken });
    expect(cronIssues()).toHaveLength(1);
  });
  it("PST-23 a missing scheduler file alerts", async () => {
    await run({ workflowText: null });
    expect(must(gh.issues.find((i) => i.title.includes("ops-cron-lines"))).body).toContain(
      "not found",
    );
  });
  it("PST-11 the cron extraction reads quoted lines and ignores comments", () => {
    expect(extractCronLines('  - cron: "7,22 22 * * 2,4" # window\n  - cron: 7 1 * * 3')).toEqual([
      "7,22 22 * * 2,4",
      "7 1 * * 3",
    ]);
  });
});

const mergedPull = (sha: string): PullInfo => ({
  ...must(new FakeGitHub().pulls[0]),
  merged_at: "2026-11-26T20:00:00Z",
  merge_commit_sha: sha,
});

describe("PST-33 trust checks (acceptance 9)", () => {
  beforeEach(() => {
    gh.pathCommits = ["direct1111111", "merged222222"];
    gh.pullsBySha.set("direct1111111", []);
    gh.pullsBySha.set("merged222222", [mergedPull("merged222222")]);
    gh.commitFilesMap.set("direct1111111", [".github/workflows/posts-publish.yml", "README.md"]);
  });
  it("PST-33 a direct push under .github/workflows/ opens an ops-security alert naming file and commit, once", async () => {
    await run();
    await run();
    const alerts = gh.issues.filter((i) => i.labels.includes("ops-security"));
    expect(alerts).toHaveLength(1);
    expect(must(alerts[0]).body).toContain(".github/workflows/posts-publish.yml");
    expect(must(alerts[0]).body).toContain("direct1111111");
    expect(must(alerts[0]).body).not.toContain("README.md");
  });
  it("PST-33 a commit that is the merge commit of a merged PR is not flagged", async () => {
    gh.pathCommits = ["merged222222"];
    await run();
    expect(gh.issues.filter((i) => i.labels.includes("ops-security"))).toEqual([]);
  });
  it("PST-33 a PR that is open for the commit does not make it legitimate", async () => {
    gh.pathCommits = ["merged222222"];
    gh.pullsBySha.set("merged222222", [{ ...mergedPull("merged222222"), merged_at: null }]);
    await run();
    expect(gh.issues.filter((i) => i.labels.includes("ops-security"))).toHaveLength(1);
  });
  it("PST-33 a branch with workflow changes alerts; the head of an open ops-workflow: PR only gets one low-priority notice", async () => {
    gh.pathCommits = [];
    gh.branches = [
      { name: "main", sha: "m".repeat(40) },
      { name: "sneaky", sha: "a1b2c3d4e5f6" },
      { name: "wf-change", sha: "f6e5d4c3b2a1" },
      { name: "posts-only", sha: "0123456789ab" },
    ];
    gh.branchFiles.set("sneaky", [".github/workflows/evil.yml"]);
    gh.branchFiles.set("wf-change", [".github/workflows/posts-publish.yml"]);
    gh.branchFiles.set("posts-only", ["posts/2026/x.json"]);
    gh.openPulls = [
      {
        ...must(gh.pulls[0]),
        number: 77,
        state: "open",
        merged_at: null,
        title: "ops-workflow: change the cron",
        head_ref: "wf-change",
      },
    ];
    await run();
    await run();
    const security = gh.issues.filter((i) => i.labels.includes("ops-security"));
    expect(security).toHaveLength(2);
    const alert = must(security.find((i) => i.body.includes("sneaky")));
    expect(alert.body).toContain(".github/workflows/evil.yml");
    expect(alert.body).toContain("a1b2c3d4e5f6");
    const notice = must(security.find((i) => i.title.includes("ops-workflow-pr-77")));
    expect(notice.body).toContain("Low priority");
    expect(security.some((i) => i.body.includes("posts-only"))).toBe(false);
  });
  it("PST-33 a squash-merged stale branch whose files equal main is not flagged", async () => {
    gh.pathCommits = [];
    gh.branches = [{ name: "stale", sha: "9999999aaaaa" }];
    gh.branchFiles.set("stale", [".github/workflows/posts-publish.yml"]);
    gh.fileShas.set("stale:.github/workflows/posts-publish.yml", "blob1");
    gh.fileShas.set("main:.github/workflows/posts-publish.yml", "blob1");
    await run();
    expect(gh.issues.filter((i) => i.labels.includes("ops-security"))).toEqual([]);
  });
  it("PST-33 a branch whose PR title does not start with ops-workflow: is flagged", async () => {
    gh.pathCommits = [];
    gh.branches = [{ name: "wf-change", sha: "f6e5d4c3b2a1" }];
    gh.branchFiles.set("wf-change", [".github/workflows/posts-publish.yml"]);
    gh.openPulls = [
      {
        ...must(gh.pulls[0]),
        number: 78,
        state: "open",
        merged_at: null,
        title: "chore: tidy",
        head_ref: "wf-change",
      },
    ];
    await run();
    expect(gh.issues.filter((i) => i.labels.includes("ops-security"))[0]?.body).toContain(
      "wf-change",
    );
  });
});

describe("PST-11 cancelled runs (acceptance 10)", () => {
  const runOf = (id: number, conclusion: string | null, daysAgo = 1) => ({
    id,
    status: "completed",
    conclusion,
    created_at: new Date(NOW.getTime() - daysAgo * DAY).toISOString(),
  });
  it("PST-11 one alert per cancelled run id, none for others, and a second run changes nothing", async () => {
    gh.workflowRuns.set("posts-publish.yml", [runOf(11, "cancelled"), runOf(12, "success")]);
    gh.workflowRuns.set("posts-daily.yml", [runOf(21, "cancelled"), runOf(22, "cancelled", 30)]);
    await run();
    const alerts = gh.issues.filter((i) => i.body.includes("Run id:"));
    expect(alerts.map((i) => i.body.split("\n")[0]).sort()).toEqual(["Run id: 11", "Run id: 21"]);
    const writes = gh.writes.length;
    await run();
    expect(gh.writes).toHaveLength(writes);
  });
});

describe("PST-11 and PST-23 the once-a-day marker", () => {
  it("PST-11 PST-23 a second daily run on the same day runs every step again but no token check; a new day checks the tokens again", async () => {
    await run();
    expect(stepsOn()).toEqual(ALL_STEPS_ON);
    const commits = [...store.commits];
    const calls = net.calls.length;
    log = [];
    await run(); // the evening run of the same date (H1): not skipped as a whole
    expect(log.join("\n")).toContain("cron-coverage: ok");
    expect(log.join("\n")).not.toContain("already ran today");
    expect(net.calls).toHaveLength(calls);
    expect(store.commits).toEqual(commits);
    await run({ now: new Date(NOW.getTime() + DAY) });
    expect(net.calls.length).toBeGreaterThan(calls);
    expect(Object.values(stepsOn())).toEqual(DAILY_STEPS.map(() => "2026-11-28"));
  });
  it("PST-11 M3 a step that errors stays unmarked and its retry opens no second alert", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        youtube: { ...published("2026-11-26T22:05:00Z"), status: "queued", published_at: null },
      },
    });
    const original = yt.videoStatus.bind(yt);
    yt.videoStatus = async () => {
      throw new ApiError("YouTube", 503, "backend");
    };
    const first = await run({}, makeRecord());
    expect(first.errors).toBeGreaterThan(0);
    expect(stepsOn()["missed-slots"]).toBeUndefined();
    expect(stepsOn()["cron-coverage"]).toBe("2026-11-27");
    const alerts = gh.issues.map((i) => i.title);
    expect(alerts).toEqual([`Post alert: ${STEM} (instagram)`]);
    await run({}, makeRecord());
    expect(gh.issues.map((i) => i.title)).toEqual(alerts);
    expect(stepsOn()["missed-slots"]).toBeUndefined();
    yt.videoStatus = original;
    await run({}, makeRecord());
    expect(gh.issues.map((i) => i.title)).toEqual(alerts);
    expect(stepsOn()["missed-slots"]).toBe("2026-11-27");
  });
  it("PST-11 an unreadable tokens file gets no marker and is not rewritten", async () => {
    store.tokensText = "{not json";
    await run();
    expect(store.tokensText).toBe("{not json");
    expect(store.commits).not.toContain("chore(posts-state): daily steps done");
  });
  it("PST-11 a daily pass without META_APP_ID and META_APP_SECRET does not mark the Instagram check; a later pass with them does it, and YouTube is not refreshed twice", async () => {
    const withoutMeta = { ...secretsAll(), metaAppId: undefined, metaAppSecret: undefined };
    await run({ secrets: withoutMeta });
    expect(stepsOn()["tokens:instagram"]).toBeUndefined();
    expect(stepsOn()["tokens:youtube"]).toBe("2026-11-27");
    expect(net.calls.some((c) => c.url.includes("debug_token"))).toBe(false);
    const refreshes = (): number =>
      net.calls.filter((c) => c.url === "https://oauth2.googleapis.com/token").length;
    const before = refreshes();
    await run(); // the real daily job, same day, with the secrets
    expect(net.calls.some((c) => c.url.includes("debug_token"))).toBe(true);
    expect(refreshes()).toBe(before);
    expect(stepsOn()["tokens:instagram"]).toBe("2026-11-27");
  });
  it("PST-11 a daily run that is only a dry run leaves no marker", async () => {
    await run({ dryRun: true });
    expect(store.tokensText).toBeNull();
  });
});

describe("PST-15 and PST-12 ai_label in the daily job", () => {
  // The reminder fallback: Instagram and TikTok without their API AI labels (#375).
  beforeEach(() => {
    labelApi = ["youtube"];
  });
  it("PST-15 PST-12 a missed ai_label slot ensures one reminder per platform, writes no state, and a second run of the same day writes nothing", async () => {
    const record = igOnly({ ai_label: true });
    await run({}, record);
    expect(gh.issues.map((i) => i.title).sort()).toEqual([`Post reminder: ${STEM} (instagram)`]);
    expect(await store.read(STEM)).toBeNull(); // PST-07: a reminder is not a state
    const writes = gh.writes.length;
    const commits = store.commits.length;
    await run({}, record);
    expect(gh.writes).toHaveLength(writes);
    expect(store.commits).toHaveLength(commits);
  });
  it("PST-15 PST-12 missed ai_label slot: YouTube skipped with one alert, Instagram reminder, no YouTube reminder", async () => {
    const record = makeRecord({ ai_label: true });
    await run({}, record);
    expect(gh.issues.filter((i) => i.labels.includes("post-reminder")).map((i) => i.title)).toEqual(
      [`Post reminder: ${STEM} (instagram)`],
    );
    // T18: one combined alert for the skipped YouTube slot (nothing else was published).
    expect(gh.alertIssues()).toHaveLength(1);
    expect(gh.alertIssues()[0]?.body).toContain("youtube");
    const state = await store.read(STEM);
    expect(state?.platforms.youtube?.status).toBe("skipped");
    expect(state?.platforms.instagram).toBeUndefined();
    const writes = gh.writes.length;
    const commits = store.commits.length;
    await run({}, record);
    expect(gh.writes).toHaveLength(writes);
    expect(store.commits).toHaveLength(commits);
  });
  it("PST-17 the daily reminder check uses the approval check only and never calls the probe", async () => {
    let probed = 0;
    const probe = async () => {
      probed++;
      return { width: 1080, height: 1920, durationS: 30 };
    };
    await run({ probe } as unknown as Partial<DailyDeps>, igOnly({ ai_label: true }));
    expect(gh.issues).toHaveLength(1);
    expect(probed).toBe(0);
  });
  it("PST-17 PST-10 no reminder for a record that fails the approval check", async () => {
    gh.pulls = [];
    await run({}, igOnly({ ai_label: true }));
    expect(gh.issues).toEqual([]);
    expect(await store.read(STEM)).toBeNull();
  });
  it("PST-17 PST-10 an open reminder is closed with a comment when the record fails the approval check", async () => {
    gh.issues.push({
      number: 7,
      state: "open",
      title: `Post reminder: ${STEM} (instagram)`,
      body: "x",
      labels: ["post-reminder"],
    });
    gh.pulls = [];
    await run({}, igOnly({ ai_label: true }));
    expect(must(gh.issues.find((i) => i.number === 7)).state).toBe("closed");
    expect(gh.comments).toHaveLength(1);
  });
  it("PST-17 PST-15 a published platform needs no reminder", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: { instagram: published("2026-11-26T22:05:00Z") },
    });
    await run({}, igOnly({ ai_label: true }));
    expect(gh.issues.map((i) => i.title)).toEqual([]);
  });
});

describe("PST-24 an alert closes by itself after a later success", () => {
  const tokenIssue = () =>
    must(gh.issues.find((i) => i.title === "Token expiry: tokens (instagram)"));
  const noLeak = (): void => {
    for (const comment of gh.comments) {
      expect(comment).not.toMatch(/https?:\/\//);
      for (const secret of Object.values(KEYS)) expect(comment).not.toContain(secret);
    }
  };
  it("PST-24 (b) the token-expiry alert of one token closes when that token's check passes again; another token's alert stays", async () => {
    net.ig = { status: 400, body: { error: { code: 190 } } };
    net.refresh.status = 400;
    await run();
    const yt = must(gh.issues.find((i) => i.title === "Token expiry: tokens (youtube)"));
    expect(tokenIssue().state).toBe("open");
    // The next day the Instagram token is fine again, YouTube is not.
    net.ig = {
      status: 200,
      body: { data: { is_valid: true, expires_at: 0, scopes: ["instagram_content_publish"] } },
    };
    store.tokensText = null;
    await run({ now: new Date(NOW.getTime() + DAY) });
    expect(tokenIssue().state).toBe("closed");
    expect(yt.state).toBe("open");
    expect(gh.comments.filter((c) => c.startsWith("Fixed:"))).toHaveLength(1);
    noLeak();
    const writes = gh.writes.length;
    await run({ now: new Date(NOW.getTime() + DAY) });
    expect(gh.writes).toHaveLength(writes);
    expect(tokenIssue().state).toBe("closed"); // never reopened
  });
  it("PST-24 (a) a missed slot whose post turns out to be public closes the platform's alert", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          ...published("2026-11-26T22:05:00Z"),
          status: "queued",
          published_at: null,
          platform_id: "container-9",
        },
      },
    });
    gh.issues.push({
      number: 60,
      state: "open",
      title: `Post alert: ${STEM} (instagram)`,
      labels: ["post-alert"],
      body: "x",
    });
    ig.statuses.set("container-9", "PUBLISHED");
    await run({}, makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }));
    expect(must(gh.issues.find((i) => i.number === 60)).state).toBe("closed");
    noLeak();
    const writes = gh.writes.length;
    await run({}, makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }));
    expect(gh.writes).toHaveLength(writes);
  });
  it("PST-24 a failing close (503) is logged with status and code, fails nothing, and the other token checks still run", async () => {
    net.ig = { status: 400, body: { error: { code: 190 } } };
    await run();
    net.ig = {
      status: 200,
      body: { data: { is_valid: true, expires_at: 0, scopes: ["instagram_content_publish"] } },
    };
    store.tokensText = null;
    gh.updateIssue = async () => {
      throw new ApiError("GitHub", 503, "unavailable");
    };
    const report = await run({ now: new Date(NOW.getTime() + DAY) });
    expect(log.join("\n")).toContain("close alert: error (http_status=503, code=unavailable)");
    expect(report.errors).toBe(0);
    expect(stepsOn()["tokens:youtube"]).toBe("2026-11-28");
    expect(stepsOn()["tokens:instagram"]).toBe("2026-11-28");
  });
  it("PST-24 (b) a token alert in dry run is not closed", async () => {
    net.ig = { status: 400, body: { error: { code: 190 } } };
    await run();
    net.ig = {
      status: 200,
      body: { data: { is_valid: true, expires_at: 0, scopes: ["instagram_content_publish"] } },
    };
    store.tokensText = null;
    await run({ dryRun: true });
    expect(tokenIssue().state).toBe("open");
  });
  it("PST-24 (c) the cron-coverage alert closes when the cron lines match again; ops-security and cancelled-run alerts stay", async () => {
    gh.issues.push(
      {
        number: 70,
        state: "open",
        title: "Ops security: workflow-push-abc1234 (all)",
        body: "x",
        labels: ["ops-security"],
      },
      {
        number: 71,
        state: "open",
        title: "Post alert: run-11 (all)",
        body: "Run id: 11",
        labels: ["post-alert"],
      },
    );
    await run({ workflowText: 'on:\n  schedule:\n    - cron: "1 1 * * 1"' });
    const cron = () => must(gh.issues.find((i) => i.title === "Post alert: ops-cron-lines (all)"));
    expect(cron().state).toBe("open");
    await run();
    expect(cron().state).toBe("closed");
    expect(
      gh.issues.filter((i) => i.number === 70 || i.number === 71).every((i) => i.state === "open"),
    ).toBe(true);
    expect(gh.comments.filter((c) => c.startsWith("Fixed:"))).toHaveLength(1);
    noLeak();
    const writes = gh.writes.length;
    await run();
    expect(gh.writes).toHaveLength(writes);
    expect(cron().state).toBe("closed");
  });
});

describe("PST-19 verification, PST-41 no Content ID issue", () => {
  it("PST-41 the daily job opens no Content ID issue", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        youtube: {
          ...published("2026-11-26T22:10:00Z"),
          url: "https://www.youtube.com/shorts/abc",
        },
      },
    });
    await run({}, makeRecord());
    await run({}, makeRecord());
    expect(titles().some((t) => /content id/i.test(t))).toBe(false);
    expect(gh.issues.some((i) => i.labels.includes("post-metrics"))).toBe(false);
  });
  it("PST-19 an Instagram post without a url gets its permalink read and stored", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: { instagram: published("2026-11-26T22:10:00Z") },
    });
    await run({}, makeRecord());
    expect((await store.read(STEM))?.platforms.instagram?.url).toBe(
      "https://www.instagram.com/reel/abc/",
    );
    expect(ig.count("permalink")).toBe(1);
  });
  it("PST-19 when the permalink cannot be read, one reminder issue says so and the url stays null", async () => {
    ig.permalink = async () => {
      throw new ApiError("Instagram", 400, "100");
    };
    await store.write(STEM, {
      schema: 1,
      platforms: { instagram: published("2026-11-26T22:10:00Z") },
    });
    await run({}, makeRecord());
    await run({}, makeRecord());
    expect((await store.read(STEM))?.platforms.instagram?.url).toBeNull();
    const issues = gh.issues.filter((i) => i.title === `Instagram permalink for ${STEM}`);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.body).toContain("paste it in this issue");
  });
});

describe("T18 unmerged records in the daily job", () => {
  it("T18 an open record PR whose post time passed gets the alert, and the daily job never merges", async () => {
    const open = {
      ...must(gh.pulls[0]),
      number: 30,
      state: "open",
      merged_at: null,
      merge_commit_sha: null,
    };
    gh.openPulls = [open];
    gh.pulls = [open];
    gh.pullFiles.set(30, [{ filename: RECORD_PATH, status: "added" }]);
    gh.getFileText = async () => JSON.stringify(makeRecord());
    await run();
    const alert = must(
      gh.issues.find((i) => i.title === `${STEM}: record not merged at post time`),
    );
    expect(alert.labels).toEqual(["post-alert"]);
    expect(gh.writes.some((w) => w.startsWith("merge"))).toBe(false);
  });
});

describe("PST-23 steps are independent and safe", () => {
  it("PST-23 a step that fails is logged with status and code only and the others still run", async () => {
    gh.listBranches = async () => {
      throw new ApiError("GitHub", 500, null);
    };
    gh.workflowRuns.set("posts-publish.yml", [
      { id: 5, status: "completed", conclusion: "cancelled", created_at: NOW.toISOString() },
    ]);
    const report = await run();
    expect(report.errors).toBe(1);
    expect(log.join("\n")).toContain("trust: error (http_status=500, code=none)");
    expect(gh.issues.some((i) => i.body.includes("Run id: 5"))).toBe(true);
  });
  it("PST-23 a dry run reads GitHub, prints the plan, and writes and calls nothing else", async () => {
    gh.workflowRuns.set("posts-publish.yml", [
      { id: 5, status: "completed", conclusion: "cancelled", created_at: NOW.toISOString() },
    ]);
    await run({ dryRun: true }, makeRecord());
    expect(gh.writes).toEqual([]);
    expect(store.commits).toEqual([]);
    expect(store.files.size).toBe(0);
    expect(store.tokensText).toBeNull();
    expect(net.calls).toEqual([]);
    expect(ig.calls).toEqual([]);
    expect(yt.calls).toEqual([]);
    expect(log.join("\n")).toContain("would open");
  });
  it("PST-23 a rerun of a full day changes nothing", async () => {
    gh.workflowRuns.set("posts-publish.yml", [
      { id: 5, status: "completed", conclusion: "cancelled", created_at: NOW.toISOString() },
    ]);
    await run({}, makeRecord());
    const writes = gh.writes.length;
    const issues = gh.issues.length;
    await run({}, makeRecord());
    expect(gh.issues).toHaveLength(issues);
    expect(gh.writes).toHaveLength(writes);
  });
});

describe("PST-20 secrets in the daily output (acceptance 8)", () => {
  it("PST-20 no token, header, URL or query string is printed, and every secret is masked first", async () => {
    net.ig.body = { data: { is_valid: false, scopes: [] } };
    net.refresh.scope = "x";
    net.patHeader = "2026-12-02 10:00:00 UTC";
    gh.workflowRuns.set("posts-publish.yml", [
      { id: 5, status: "completed", conclusion: "cancelled", created_at: NOW.toISOString() },
    ]);
    await run({ secrets: { ...secretsAll(), opsPat: KEYS.pat } }, makeRecord());
    const masks = log.filter((l) => l.startsWith("::add-mask::")).map((l) => l.slice(12));
    expect(masks).toEqual(
      expect.arrayContaining([
        KEYS.ig,
        KEYS.appId,
        KEYS.appSecret,
        `${KEYS.appId}|${KEYS.appSecret}`,
        KEYS.ytClient,
        KEYS.ytRefresh,
        KEYS.ytAccess,
        KEYS.pat,
      ]),
    );
    // Every mask line comes before the first use (the first network call prints after the masks).
    const rest = log.filter((l) => !l.startsWith("::add-mask::")).join("\n");
    for (const secret of Object.values(KEYS)) expect(rest).not.toContain(secret);
    expect(rest).not.toMatch(/https?:\/\//);
    expect(rest).not.toContain("?");
    expect(rest).not.toMatch(/authorization|bearer/i);
    const bodies = gh.issues.map((i) => i.body).join("\n");
    const files = [...store.files.values(), store.tokensText ?? ""].join("\n");
    for (const secret of Object.values(KEYS)) {
      expect(bodies).not.toContain(secret);
      expect(files).not.toContain(secret);
    }
    expect(bodies).not.toMatch(/https?:\/\/[^\s]*\?/);
  });
});

// --- TikTok (PST-16, PST-19, PST-22, PST-23) ---------------------------------------------------

const TT_SECRETS = {
  tiktokClientKey: "tt-client-key",
  tiktokClientSecret: "TT-CLIENT-SECRET-777",
  tiktokRefreshToken: "TT-REFRESH-888",
};
const ttSecrets = (): DailyDeps["secrets"] => ({
  igAccessToken: KEYS.ig,
  metaAppId: KEYS.appId,
  metaAppSecret: KEYS.appSecret,
  ytClientId: "yt-client-id",
  ytClientSecret: KEYS.ytClient,
  ytRefreshToken: KEYS.ytRefresh,
  ...TT_SECRETS,
});
const ttEntry = (over: Record<string, unknown> = {}) => ({
  status: "queued" as const,
  attempts: 1,
  platform_id: "v_pub_7",
  url: null,
  published_at: null,
  issue: null,
  error: null,
  metrics: null,
  ...over,
});
const seedTiktok = (over: Record<string, unknown> = {}) =>
  store.write(STEM, { schema: 1, platforms: { tiktok: ttEntry(over) } });
const tiktokNow = async () => (await store.read(STEM))?.platforms.tiktok;
const reminders = () => gh.issues.filter((i) => i.labels.includes("post-reminder"));

describe("PST-22 TikTok token check (daily)", () => {
  it("PST-22 a refresh that works stores the expiry date only and opens nothing", async () => {
    const report = await run({ secrets: ttSecrets() });
    expect(report.errors).toBe(0);
    expect(tt.count("session")).toBe(1);
    expect(JSON.parse(store.tokensText ?? "{}").tiktok).toEqual({
      ok: true,
      expires_on: "2027-11-27",
    });
    expect(gh.issues).toEqual([]);
    expect(store.tokensText).not.toContain(TT_SECRETS.tiktokRefreshToken);
  });
  it("PST-23 a refresh token with less than TIKTOK_TOKEN_WARN_DAYS left opens one token-expiry alert, once", async () => {
    tt.refreshExpiresInS = 10 * 86_400;
    await run({ secrets: ttSecrets() });
    await run({ secrets: ttSecrets() });
    const issue = must(gh.issues.find((i) => i.labels.includes("token-expiry")));
    expect(gh.issues).toHaveLength(1);
    expect(issue.body).toContain("2026-12-07");
    expect(issue.body).toContain("TIKTOK_REFRESH_TOKEN");
    expect(JSON.parse(store.tokensText ?? "{}").tiktok.ok).toBe(false);
  });
  it("PST-21 a token without the scope video.publish alerts", async () => {
    tt.scopes = ["user.info.basic", "video.upload"];
    await run({ secrets: ttSecrets() });
    expect(must(gh.issues[0]).body).toContain("video.publish");
  });
  it("PST-22 a refused refresh (invalid_grant) alerts with status and code, never a body", async () => {
    tt.fails.set("session", new ApiError("TikTok", 400, "invalid_grant"));
    await run({ secrets: ttSecrets() });
    const issue = must(gh.issues[0]);
    expect(issue.body).toContain("http_status=400, code=invalid_grant");
    expect(issue.labels).toContain("token-expiry");
  });
  it("PST-22.4 a rotated refresh token that cannot be written opens an alert at once and counts an error", async () => {
    tt.fails.set("session", secretWriteFailure());
    const report = await run({ secrets: ttSecrets() });
    expect(report.errors).toBe(1);
    const issue = must(gh.issues.find((i) => i.labels.includes("token-expiry")));
    expect(issue.title).toBe("Token expiry: tiktok-refresh-token (tiktok)");
    expect(issue.body).toContain("OPS_SECRETS_PAT");
  });
  it("PST-22 a server error is no verdict: counted, no alert", async () => {
    tt.fails.set("session", new ApiError("TikTok", 503, null));
    const report = await run({ secrets: ttSecrets() });
    expect(report.errors).toBe(1);
    expect(gh.issues).toEqual([]);
  });
  it("PST-22 without the TikTok secrets the check is skipped with a log line, no error", async () => {
    const report = await run();
    expect(tt.calls).toEqual([]);
    expect(log.join("\n")).toContain("TikTok check skipped");
    expect(report.errors).toBe(0);
  });
});

describe("PST-19 TikTok status polling (daily)", () => {
  const record = () => makeTiktokRecord();

  it("PST-19 a queued TikTok post that completed is published, with the 'make it public' reminder", async () => {
    await seedTiktok();
    await run({}, record());
    expect(await tiktokNow()).toMatchObject({ status: "published", url: null });
    expect(reminders()).toHaveLength(1);
    expect(must(reminders()[0]).title).toBe("Make the TikTok post public: restart-after-gap");
    expect((await tiktokNow())?.issue).toBe(must(reminders()[0]).number);
  });

  it("PST-19 a post still processing stays queued and a rerun changes nothing", async () => {
    await seedTiktok();
    tt.status = { status: "PROCESSING_UPLOAD", failReason: null, publicPostId: null };
    // A record that is still inside the window: the daily job only reads the status.
    const inWindow = makeTiktokRecord();
    await run({ now: new Date("2026-11-26T22:30:00Z") }, inWindow);
    expect((await tiktokNow())?.status).toBe("queued");
    expect(gh.issues).toEqual([]);
    expect(tt.count("init")).toBe(0);
  });

  it("PST-16 FAILED in the status becomes failed with the reason code", async () => {
    await seedTiktok();
    tt.status = { status: "FAILED", failReason: "duration_check_failed", publicPostId: null };
    await run({ now: new Date("2026-11-26T22:30:00Z") }, record());
    expect(await tiktokNow()).toMatchObject({
      status: "failed",
      error: { http_status: 200, code: "duration_check_failed" },
    });
  });

  it("PST-25 a queued post that reaches FAILED opens one post-alert with the code, linked in the state", async () => {
    await seedTiktok();
    tt.status = { status: "FAILED", failReason: "duration_check_failed", publicPostId: null };
    await run({ now: new Date("2026-11-26T22:30:00Z") }, record());
    await run({ now: new Date("2026-11-26T22:30:00Z") }, record());
    const alerts = gh.alertIssues();
    expect(alerts).toHaveLength(1);
    expect(must(alerts[0]).body).toContain("duration_check_failed");
    expect((await tiktokNow())?.issue).toBe(must(alerts[0]).number);
  });

  it("PST-19 a public post id fills the URL and closes the reminder with the URL in a comment", async () => {
    await seedTiktok({
      status: "published",
      published_at: "2026-11-26T22:05:00.000Z",
      issue: 100,
    });
    gh.issues.push({
      number: 100,
      state: "open",
      title: "Make the TikTok post public: restart-after-gap",
      labels: ["post-reminder"],
      body: "steps",
    });
    tt.status = {
      status: "PUBLISH_COMPLETE",
      failReason: null,
      publicPostId: "7300000000000000000",
    };
    await run({}, record());
    expect((await tiktokNow())?.url).toBe(
      "https://www.tiktok.com/@careeros/video/7300000000000000000",
    );
    expect(must(gh.issues.find((i) => i.number === 100)).state).toBe("closed");
    expect(gh.comments.some((c) => c.includes("/video/7300000000000000000"))).toBe(true);
  });

  it("PST-24 (a) a queued TikTok post that reaches PUBLISH_COMPLETE closes its failed-upload alert, once", async () => {
    await seedTiktok();
    gh.issues.push({
      number: 60,
      state: "open",
      title: `Post alert: ${STEM} (tiktok)`,
      labels: ["post-alert"],
      body: "x",
    });
    tt.status = { status: "PUBLISH_COMPLETE", failReason: null, publicPostId: null };
    await run({ now: new Date("2026-11-26T22:30:00Z") }, record());
    expect(must(gh.issues.find((i) => i.number === 60)).state).toBe("closed");
    expect(gh.comments.filter((c) => c.startsWith("Fixed:"))).toHaveLength(1);
    expect(gh.comments.join("\n")).not.toMatch(/https?:\/\//);
    const writes = gh.writes.length;
    await run({ now: new Date("2026-11-26T22:30:00Z") }, record());
    expect(gh.writes).toHaveLength(writes);
  });

  it("PST-19 while TikTok reports no public id the URL stays empty, the reminder stays open, and a rerun writes nothing", async () => {
    await seedTiktok({
      status: "published",
      published_at: "2026-11-26T22:05:00.000Z",
      issue: 100,
    });
    gh.issues.push({
      number: 100,
      state: "open",
      title: "Make the TikTok post public: restart-after-gap",
      labels: ["post-reminder"],
      body: "steps",
    });
    await run({}, record());
    const tiktokCommits = () => store.commits.filter((c) => c.includes("tiktok")).length;
    const commits = tiktokCommits();
    const writes = gh.writes.length;
    await run({}, record());
    expect((await tiktokNow())?.url).toBeNull();
    expect(must(gh.issues.find((i) => i.number === 100)).state).toBe("open");
    expect(tiktokCommits()).toBe(commits);
    expect(gh.writes).toHaveLength(writes);
  });

  it("PST-19 a private post older than the lookback is not polled any more", async () => {
    await seedTiktok({
      status: "published",
      published_at: "2026-10-01T22:05:00.000Z",
      issue: 100,
    });
    await run({}, record());
    expect(tt.count("status")).toBe(0);
  });

  it("PST-12 a TikTok post queued with an id after its window is recorded published, not skipped", async () => {
    await seedTiktok();
    await run({}, record());
    expect((await tiktokNow())?.status).toBe("published");
  });

  it("PST-12 PST-14a a TikTok post with an id that is not complete after its window becomes failed with an alert, never skipped", async () => {
    await seedTiktok();
    tt.status = { status: "PROCESSING_UPLOAD", failReason: null, publicPostId: null };
    await run({}, record());
    expect(await tiktokNow()).toMatchObject({ status: "failed", error: { code: "not_public" } });
    expect(gh.alertIssues().some((i) => i.body.includes("TikTok"))).toBe(true);
  });

  it("PST-23 a dry run asks nothing and writes nothing", async () => {
    await seedTiktok({ status: "published", published_at: "2026-11-26T22:05:00.000Z" });
    await run({ dryRun: true, secrets: ttSecrets() }, record());
    expect(tt.calls).toEqual([]);
    expect(log.join("\n")).toContain("would ask TikTok");
  });

  it("PST-20 PST-23 a status that cannot be read is logged with status and code only and counted", async () => {
    await seedTiktok();
    tt.fails.set("status", new ApiError("TikTok", 500, "internal"));
    const report = await run({ now: new Date("2026-11-26T22:30:00Z") }, record());
    expect(report.errors).toBeGreaterThanOrEqual(1);
    expect(log.join("\n")).toContain("http_status=500, code=internal");
    expect((await tiktokNow())?.status).toBe("queued");
  });
});
