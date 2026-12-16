import { beforeEach, describe, expect, it } from "vitest";
import {
  cronLines,
  POST_DAYS,
  POST_TIMEZONE,
  type PostPlatform,
  type PostRecord,
} from "../../packages/shared/src/posts.ts";
import type { WorkflowRun } from "./github.ts";
import { ApiError } from "./mask.ts";
import {
  parseAiLabelPlatforms,
  runScheduler,
  type SchedulerDeps,
  type SchedulerReport,
} from "./scheduler.ts";
import { MemoryStateStore, StatePushError } from "./state.ts";
import {
  at,
  FakeGitHub,
  FakeInstagram,
  FakeTiktok,
  FakeYoutube,
  goodProbe,
  makeRecord,
  must,
  RECORD_PATH,
  recordFile,
  SECRETS,
  STEM,
} from "./testkit.ts";

let gh: FakeGitHub;
let store: MemoryStateStore;
let ig: FakeInstagram;
let yt: FakeYoutube;
let tt: FakeTiktok;
let log: string[];
/** PST-15: AI-label platforms for the tests of the reminder fallback (POSTS_AI_LABEL_PLATFORMS). */
let labelApi: PostPlatform[] | null = null;

beforeEach(() => {
  gh = new FakeGitHub();
  store = new MemoryStateStore();
  ig = new FakeInstagram();
  yt = new FakeYoutube();
  tt = new FakeTiktok();
  log = [];
  labelApi = null;
});

const run = (
  minutes: number,
  over: Partial<SchedulerDeps> = {},
  record: PostRecord = makeRecord(),
): Promise<SchedulerReport> =>
  runScheduler({
    gh,
    store,
    instagram: ig,
    youtube: yt,
    tiktok: tt,
    probe: goodProbe,
    files: [recordFile(record)],
    now: at(minutes),
    clock: () => at(minutes),
    postTime: "19:00",
    approverLogin: "github-actions[bot]",
    dryRun: false,
    out: (line) => log.push(line),
    ...(labelApi ? { aiLabelPlatforms: labelApi } : {}),
    ...over,
  });

const stateOf = async () => (await store.read(STEM))?.platforms;

/** An Instagram-only record: YouTube posts automatically even with `ai_label: true` (PST-15). */
const igOnly = (over: Partial<PostRecord> = {}): PostRecord => {
  const base = makeRecord();
  return { ...base, ...over, platforms: { instagram: must(base.platforms.instagram) } };
};

describe("PST-14 and PST-14a: a full run", () => {
  it("PST-13 a full run publishes once on each platform and a rerun posts nothing again", async () => {
    await run(5);
    expect(ig.count("publish")).toBe(1);
    expect(yt.count("upload")).toBe(1);
    const s = await stateOf();
    expect(s?.instagram).toMatchObject({ status: "published", platform_id: "media-1" });
    expect(s?.youtube).toMatchObject({ status: "published", platform_id: "yt-video-1" });
    await run(20);
    expect(ig.count("publish")).toBe(1);
    expect(ig.count("create")).toBe(1);
    expect(yt.count("upload")).toBe(1);
  });

  it("PST-13 queued is pushed before the publish call and before the upload starts", async () => {
    const seen: string[] = [];
    ig.onBeforePublish = () => seen.push(`ig:${store.commits.join("|")}`);
    const origStart = yt.startUpload.bind(yt);
    yt.startUpload = async (t) => {
      seen.push(`yt:${store.commits.join("|")}`);
      return origStart(t);
    };
    await run(5);
    expect(seen[0]).toContain("instagram queued");
    expect(seen[1]).toContain("youtube queued");
  });

  it("PST-13 a push that fails stops the run before any publish", async () => {
    store.failPushes = 99;
    await expect(run(5)).rejects.toThrow("could not be pushed");
    expect(ig.count("publish")).toBe(0);
    expect(yt.count("upload")).toBe(0);
  });

  it("PST-13 a rerun after a timeout on publish asks the platform and does not publish twice", async () => {
    ig.publishFailsButPublishes = true;
    await run(5);
    const s = await stateOf();
    expect(s?.instagram).toMatchObject({ status: "published", platform_id: "container-1" });
    await run(20);
    expect(ig.count("publish")).toBe(1);
  });

  it("PST-13 a run that finds a queued container asks its status and does not make a second container", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          status: "queued",
          attempts: 1,
          platform_id: "container-9",
          url: null,
          published_at: null,
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    ig.statuses.set("container-9", "FINISHED");
    await run(20);
    expect(ig.count("create")).toBe(0);
    expect(ig.count("publish")).toBe(1);
  });

  it("PST-14 a PUBLISHED container is only recorded, never published again", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          status: "queued",
          attempts: 1,
          platform_id: "container-9",
          url: null,
          published_at: null,
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    ig.statuses.set("container-9", "PUBLISHED");
    await run(20);
    expect(ig.count("publish")).toBe(0);
    expect((await stateOf())?.instagram).toMatchObject({
      status: "published",
      platform_id: "container-9",
    });
  });

  it("PST-14 an expired container inside the window gets a new container and URL", async () => {
    ig.expiredFirst = true;
    await run(5);
    expect(ig.count("create")).toBe(2);
    expect(ig.count("publish")).toBe(1);
  });

  it("PST-14a YouTube confirms public with videos.list and a private video fails with the texts", async () => {
    yt.privacy = "private";
    await run(5, {}, makeRecord({ platforms: { youtube: must(makeRecord().platforms.youtube) } }));
    expect((await stateOf())?.youtube).toMatchObject({
      status: "failed",
      platform_id: "yt-video-1",
    });
    const alert = gh.alertIssues()[0];
    expect(alert?.body).toContain("Title: Restart");
    expect(yt.count("upload")).toBe(1);
  });
});

describe("PST-12 window and slots", () => {
  it("PST-12 a future slot is not due", async () => {
    await run(-1);
    expect(ig.calls).toEqual([]);
    expect(await stateOf()).toBeUndefined();
  });
  it("PST-12 the window end is inclusive", async () => {
    await run(90);
    expect(ig.count("publish")).toBe(1);
  });
  it("PST-12 a slot more than the window ago is skipped with an alert, never published late", async () => {
    await run(91);
    expect(ig.calls).toEqual([]);
    expect(yt.calls).toEqual([]);
    expect((await stateOf())?.instagram?.status).toBe("skipped");
    expect(gh.alertIssues()).toHaveLength(2);
  });
  it("PST-12 a missed queued post that is already public is recorded, not skipped", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          status: "queued",
          attempts: 1,
          platform_id: "container-9",
          url: null,
          published_at: null,
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    ig.statuses.set("container-9", "PUBLISHED");
    await run(
      120,
      {},
      makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }),
    );
    expect((await stateOf())?.instagram?.status).toBe("published");
  });
  it("PST-12 LinkedIn is not touched by the scheduler", async () => {
    const base = makeRecord();
    await run(
      5,
      {},
      makeRecord({
        platforms: { ...base.platforms, linkedin: must(base.platforms.instagram) },
      }),
    );
    expect((await stateOf())?.linkedin).toBeUndefined();
  });
  it("PST-12 a draft or skipped platform is left alone", async () => {
    const base = makeRecord();
    await run(
      5,
      {},
      makeRecord({
        platforms: {
          instagram: { ...must(base.platforms.instagram), status: "draft" },
          youtube: { ...must(base.platforms.youtube), status: "skipped" },
        },
      }),
    );
    expect(ig.calls).toEqual([]);
    expect(yt.calls).toEqual([]);
  });
});

describe("PST-10 approval at publish time", () => {
  const notPublished = async () => {
    await run(5);
    expect(ig.count("create")).toBe(0);
    expect(ig.count("publish")).toBe(0);
    expect(yt.count("upload")).toBe(0);
    expect((await stateOf())?.instagram?.status).toBe("failed");
    expect(gh.alertIssues().length).toBeGreaterThan(0);
  };
  it("PST-10 a record whose last commit is not a merged PR is not published and alerts", async () => {
    gh.pulls = [];
    await notPublished();
  });
  it("PST-10 a record from an open PR is not published and alerts", async () => {
    gh.pulls = [{ ...must(gh.pulls[0]), merged_at: null, state: "open" }];
    await notPublished();
  });
  it("PST-10 a merged record that fails validation is not published and alerts", async () => {
    gh.assetBytesValue = new Uint8Array([9, 9, 9]);
    await notPublished();
  });
  it("PST-10 a bot merge from another workflow is not published", async () => {
    gh.runs.set(555, { ...must(gh.runs.get(555)), path: ".github/workflows/other.yml" });
    await notPublished();
  });
  it("PST-10 a squash commit without the trailer is not published", async () => {
    gh.commit = { sha: "c".repeat(40), message: "feat(posts): x" };
    await notPublished();
  });
});

describe("PST-36 hold", () => {
  it("PST-36 a hold label on the record PR publishes nothing, changes no state, and opens one alert", async () => {
    gh.pulls = [{ ...must(gh.pulls[0]), labels: ["hold"] }];
    await run(5);
    expect(ig.calls).toEqual([]);
    expect(yt.calls).toEqual([]);
    expect(await stateOf()).toBeUndefined();
    expect(store.commits).toEqual([]);
    expect(gh.alertIssues().map((i) => i.title)).toHaveLength(2);
    await run(20);
    expect(gh.alertIssues()).toHaveLength(2);
  });
  it("PST-36 a hold label on an open issue with the stem holds the post", async () => {
    gh.issues.push({
      number: 1,
      title: `Question about ${STEM}`,
      state: "open",
      labels: ["hold"],
      body: "",
    });
    await run(5);
    expect(ig.count("publish")).toBe(0);
    expect(yt.count("upload")).toBe(0);
  });
  it("PST-36 removing the hold inside the window lets the next run continue", async () => {
    gh.pulls = [{ ...must(gh.pulls[0]), labels: ["hold"] }];
    await run(5);
    gh.pulls = [{ ...must(gh.pulls[0]), labels: [] }];
    await run(20);
    expect(ig.count("publish")).toBe(1);
    expect(yt.count("upload")).toBe(1);
  });
  it("PST-36 a hold that is still there after the window ends makes the platform skipped", async () => {
    gh.pulls = [{ ...must(gh.pulls[0]), labels: ["hold"] }];
    await run(5);
    await run(95);
    expect((await stateOf())?.instagram?.status).toBe("skipped");
    expect(ig.count("publish")).toBe(0);
  });
  it("PST-36 a hold added after the container is queued stops media_publish and keeps the state queued", async () => {
    let calls = 0;
    gh.onGetPull = () => {
      calls++;
      if (calls >= 3) gh.pulls = [{ ...must(gh.pulls[0]), labels: ["hold"] }];
    };
    await run(
      5,
      {},
      makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }),
    );
    expect(ig.count("create")).toBe(1);
    expect(ig.count("publish")).toBe(0);
    expect((await stateOf())?.instagram).toMatchObject({
      status: "queued",
      platform_id: "container-1",
    });
  });
  it("PST-36 a hold added after the YouTube queued commit undoes it and uploads nothing", async () => {
    let calls = 0;
    gh.onGetPull = () => {
      calls++;
      if (calls >= 3) gh.pulls = [{ ...must(gh.pulls[0]), labels: ["hold"] }];
    };
    await run(5, {}, makeRecord({ platforms: { youtube: must(makeRecord().platforms.youtube) } }));
    expect(yt.count("upload")).toBe(0);
    expect((await stateOf())?.youtube).toBeUndefined();
  });
});

describe("PST-15 #375 AI labels set by the APIs", () => {
  it("PST-15 #375 ai_label true posts Instagram automatically with the AI info label", async () => {
    await run(5, {}, makeRecord({ ai_label: true }));
    expect(ig.count("create")).toBe(1);
    expect(ig.aiFlags).toEqual([true]);
  });

  it("PST-15 #375 ai_label false sends no AI flag", async () => {
    await run(5, {}, makeRecord());
    expect(ig.aiFlags).toEqual([false]);
  });

  it("PST-15 #375 POSTS_AI_LABEL_PLATFORMS: unset is all three, a list narrows it, unknown names fail", () => {
    expect(parseAiLabelPlatforms(undefined)).toEqual(["youtube", "instagram", "tiktok"]);
    expect(parseAiLabelPlatforms(" ")).toEqual(["youtube", "instagram", "tiktok"]);
    expect(parseAiLabelPlatforms("youtube, tiktok")).toEqual(["youtube", "tiktok"]);
    expect(() => parseAiLabelPlatforms("youtube,linkedin")).toThrow(/unknown platform linkedin/);
  });
});

describe("PST-15 AI label guard", () => {
  // The reminder fallback: Instagram and TikTok without their API AI labels (#375).
  beforeEach(() => {
    labelApi = ["youtube"];
  });
  it("PST-15 ai_label true opens a reminder for Instagram with the label step first and does not publish it", async () => {
    await run(5, {}, makeRecord({ ai_label: true }));
    expect(ig.calls).toEqual([]);
    const reminders = gh.issues.filter((i) => i.labels.includes("post-reminder"));
    expect(reminders.map((i) => i.title)).toEqual([`Post reminder: ${STEM} (instagram)`]);
    expect(reminders[0]?.body).toContain("set the AI label");
  });
  it("PST-15 ai_label true still posts YouTube automatically", async () => {
    await run(5, {}, makeRecord({ ai_label: true }));
    expect(yt.count("upload")).toBe(1);
    expect((await stateOf())?.youtube?.status).toBe("published");
    expect(gh.issues.some((i) => i.title.includes("(youtube)"))).toBe(false);
  });
});

describe("PST-18 and PST-25 failures", () => {
  it("PST-25 a failed upload opens exactly one alert in the same run and only that platform is retried", async () => {
    ig.createFails = new ApiError("Instagram", 400, "100");
    await run(5);
    expect(gh.alertIssues().filter((i) => i.title.includes("(instagram)"))).toHaveLength(1);
    expect(yt.count("upload")).toBe(1);
    await run(20);
    await run(35);
    expect(ig.count("create")).toBe(3);
    expect(yt.count("upload")).toBe(1);
    expect(gh.alertIssues().filter((i) => i.title.includes("(instagram)"))).toHaveLength(1);
    expect((await stateOf())?.instagram).toMatchObject({
      status: "failed",
      attempts: 3,
      error: { http_status: 400, code: "100" },
    });
    await run(50);
    expect(ig.count("create")).toBe(3);
  });
  it("PST-18 the retry label allows one more attempt inside the window and is removed", async () => {
    ig.createFails = new ApiError("Instagram", 500, null);
    for (const m of [5, 20, 35]) await run(m);
    ig.createFails = null;
    gh.alertIssues()
      .find((i) => i.title.includes("(instagram)"))
      ?.labels.push("retry");
    await run(50);
    expect(ig.count("publish")).toBe(1);
    expect(gh.removedLabels).toContain("retry");
  });
  it("PST-18 outside the window the retry label is refused in a comment", async () => {
    ig.createFails = new ApiError("Instagram", 500, null);
    for (const m of [5, 20, 35]) await run(m);
    gh.alertIssues()
      .find((i) => i.title.includes("(instagram)"))
      ?.labels.push("retry");
    ig.createFails = null;
    await run(100);
    expect(ig.count("publish")).toBe(0);
    expect(gh.comments.join("\n")).toContain("cannot be retried");
  });
});

describe("PST-14a YouTube recovery", () => {
  const dead = {
    schema: 1 as const,
    platforms: {
      youtube: {
        status: "queued" as const,
        attempts: 1,
        platform_id: null,
        url: null,
        published_at: null,
        issue: null,
        error: null,
        metrics: null,
      },
    },
  };
  const ytOnly = () => makeRecord({ platforms: { youtube: must(makeRecord().platforms.youtube) } });

  it("PST-14a queued without a video id uploads nothing, becomes failed, and opens one alert", async () => {
    await store.write(STEM, dead);
    await run(20, {}, ytOnly());
    await run(35, {}, ytOnly());
    expect(yt.calls).toEqual([]);
    expect((await stateOf())?.youtube?.status).toBe("failed");
    const alerts = gh.alertIssues();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.body).toContain(
      "Check YouTube Studio for this video. If it is not there, add the label `retry`.",
    );
  });
  it("PST-14a only the retry label starts a new upload", async () => {
    await store.write(STEM, dead);
    await run(20, {}, ytOnly());
    gh.alertIssues()[0]?.labels.push("retry");
    await run(35, {}, ytOnly());
    expect(yt.count("upload")).toBe(1);
    expect((await stateOf())?.youtube?.status).toBe("published");
  });
  it("PST-14a an upload that throws is failed with no automatic second upload", async () => {
    yt.uploadFails = new ApiError("YouTube", null, null);
    await run(5, {}, ytOnly());
    await run(20, {}, ytOnly());
    expect(yt.count("upload")).toBe(1);
    expect((await stateOf())?.youtube?.status).toBe("failed");
  });
  it("PST-14a a queued video id is only checked, never uploaded again", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: { youtube: { ...dead.platforms.youtube, platform_id: "yt-video-1" } },
    });
    await run(20, {}, ytOnly());
    expect(yt.count("upload")).toBe(0);
    expect((await stateOf())?.youtube?.status).toBe("published");
  });
});

describe("T16 record not merged", () => {
  it("PST-11 an open record PR at post time opens one post-alert record not merged", async () => {
    gh.openPulls = [{ ...must(gh.pulls[0]), number: 40, state: "open", merged_at: null }];
    gh.pullFiles.set(40, [
      { filename: "posts/2026/2026-11-26-restart-after-gap.json", status: "added" },
    ]);
    await run(5, {}, makeRecord({ date: "2030-01-01" }));
    await run(20, {}, makeRecord({ date: "2030-01-01" }));
    const alerts = gh.alertIssues();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.body).toContain("not merged");
  });
});

describe("PST-11 dry run", () => {
  it("acceptance 13: a dry run prints the plan and writes and publishes nothing", async () => {
    await run(5, { dryRun: true });
    expect(gh.writes).toEqual([]);
    expect(store.commits).toEqual([]);
    expect(store.files.size).toBe(0);
    expect(ig.calls).toEqual([]);
    expect(yt.calls).toEqual([]);
    expect(log.join("\n")).toContain("would publish");
  });
  it("acceptance 13: a dry run of a missed slot and a failed approval writes nothing either", async () => {
    await run(120, { dryRun: true });
    gh.pulls = [];
    await run(5, { dryRun: true });
    expect(gh.writes).toEqual([]);
    expect(store.commits).toEqual([]);
  });
});

describe("PST-20 secrets in the output", () => {
  it("PST-20 no token, signed URL, session URI or query string is printed, and each is masked first", async () => {
    ig.publishFailsButPublishes = true;
    const printed: string[] = [];
    await run(5, { out: (l) => printed.push(l) });
    const masks = printed.filter((l) => l.startsWith("::add-mask::")).map((l) => l.slice(12));
    expect(masks).toEqual(
      expect.arrayContaining([SECRETS.signedUrl, SECRETS.ytAccess, SECRETS.session]),
    );
    const rest = printed.filter((l) => !l.startsWith("::add-mask::")).join("\n");
    for (const secret of Object.values(SECRETS)) expect(rest).not.toContain(secret);
    expect(rest).not.toMatch(/https?:\/\//);
    expect(rest).not.toContain("?");
    for (const issue of gh.issues) {
      for (const secret of Object.values(SECRETS)) expect(issue.body).not.toContain(secret);
    }
    for (const file of store.files.values()) {
      for (const secret of Object.values(SECRETS)) expect(file).not.toContain(secret);
    }
  });
  it("PST-20 an error log carries only the HTTP status and code", async () => {
    ig.createFails = new ApiError("Instagram", 400, "100");
    await run(5);
    expect(log.join("\n")).toContain("http_status=400, code=100");
  });
});

describe("H1 the clock is read again before the irreversible call", () => {
  it("PST-12 a window that closes between the container and media_publish publishes nothing", async () => {
    let current = at(5);
    ig.onWait = () => {
      current = at(95);
    };
    await run(
      5,
      { clock: () => current },
      makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }),
    );
    expect(ig.count("create")).toBe(1);
    expect(ig.count("publish")).toBe(0);
    expect((await stateOf())?.instagram).toMatchObject({
      status: "skipped",
      platform_id: "container-1",
    });
    expect(gh.alertIssues()).toHaveLength(1);
  });
  it("PST-12 a window that closes before the YouTube upload starts uploads nothing", async () => {
    let current = at(5);
    yt.onToken = () => {
      current = at(95);
    };
    await run(
      5,
      { clock: () => current },
      makeRecord({ platforms: { youtube: must(makeRecord().platforms.youtube) } }),
    );
    expect(yt.count("start")).toBe(0);
    expect(yt.count("upload")).toBe(0);
    expect((await stateOf())?.youtube?.status).toBe("skipped");
    expect(gh.alertIssues()).toHaveLength(1);
  });
  it("PST-13 published_at comes from the clock at the moment of success", async () => {
    await run(5, { clock: () => at(7) });
    expect((await stateOf())?.instagram?.published_at).toBe(at(7).toISOString());
  });
});

describe("L1, L2, L4 smaller rules", () => {
  const ytOnly = () => makeRecord({ platforms: { youtube: must(makeRecord().platforms.youtube) } });
  it("PST-14a a public video that YouTube rejected is failed with the texts", async () => {
    yt.rejected = true;
    await run(5, {}, ytOnly());
    expect((await stateOf())?.youtube?.status).toBe("failed");
    expect(gh.alertIssues()[0]?.body).toContain("Title: Restart");
  });
  it("PST-13 a queued platform found at MAX_ATTEMPTS is asked, not ignored", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          status: "queued",
          attempts: 3,
          platform_id: "container-9",
          url: null,
          published_at: null,
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    ig.statuses.set("container-9", "FINISHED");
    await run(
      20,
      {},
      makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }),
    );
    expect(ig.count("publish")).toBe(1);
  });
  it("PST-25 a queued platform at MAX_ATTEMPTS that cannot finish ends in an alert", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          status: "queued",
          attempts: 3,
          platform_id: "container-9",
          url: null,
          published_at: null,
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    ig.statuses.set("container-9", "FINISHED");
    ig.publishFails = new ApiError("Instagram", 500, null);
    await run(
      20,
      {},
      makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }),
    );
    expect((await stateOf())?.instagram?.status).toBe("failed");
    expect(gh.alertIssues()).toHaveLength(1);
  });
  it("PST-14 L2 a published post closes its alert and no permalink note is added to it", async () => {
    gh.issues.push({
      number: 7,
      state: "open",
      title: `Post alert: ${STEM} (instagram)`,
      labels: ["post-alert"],
      body: "earlier text",
    });
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          status: "queued",
          attempts: 1,
          platform_id: "container-9",
          url: null,
          published_at: null,
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    ig.statuses.set("container-9", "PUBLISHED");
    await run(
      20,
      {},
      makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }),
    );
    expect(must(gh.issues[0]).body).toBe("earlier text"); // no note: the alert closes instead
    expect(must(gh.issues[0]).state).toBe("closed"); // PST-24 (a): published, so the alert closes
  });
  it("PST-14 a resumed PUBLISHED container keeps its id, has no url, and says the permalink is read later", async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: {
        instagram: {
          status: "queued",
          attempts: 1,
          platform_id: "container-9",
          url: null,
          published_at: null,
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    ig.statuses.set("container-9", "PUBLISHED");
    await run(
      20,
      {},
      makeRecord({ platforms: { instagram: must(makeRecord().platforms.instagram) } }),
    );
    expect((await stateOf())?.instagram).toMatchObject({ platform_id: "container-9", url: null });
    expect(log.join("\n")).toContain("permalink to read by the daily job");
  });
});

/** PST-11: the daily steps need no network here: no secret is set, so every token check is skipped. */
const noNet = async (): Promise<Response> => {
  throw new Error("no network in this test");
};
const dailyDeps = (): NonNullable<SchedulerDeps["daily"]> => ({
  fetch: noNet,
  workflowText: [
    "on:",
    "  schedule:",
    ...cronLines("19:00", POST_TIMEZONE, POST_DAYS, at(-60)).map((c) => `    - cron: "${c}"`),
  ].join("\n"),
  secrets: {},
});
const cancelled = (id: number): WorkflowRun => ({
  id,
  status: "completed",
  conclusion: "cancelled",
  created_at: at(-600).toISOString(),
});
const reminderTitles = (): string[] =>
  gh.issues
    .filter((i) => i.labels.includes("post-reminder"))
    .map((i) => i.title)
    .sort();

describe("PST-11 every run reconciles (acceptance 10)", () => {
  // The reminder fallback: Instagram and TikTok without their API AI labels (#375).
  beforeEach(() => {
    labelApi = ["youtube"];
  });
  it("PST-11 acceptance 10: after a cancelled merge-reminder run and a cancelled daily run, the next run opens the reminders, does the daily steps once and one alert per cancelled run; a second run changes nothing", async () => {
    gh.workflowRuns.set("posts-auto-merge.yml", [cancelled(31)]);
    gh.workflowRuns.set("posts-daily.yml", [cancelled(32)]);
    const record = makeRecord({ ai_label: true });
    const printed: string[] = [];
    // The slot is still in the future, so only the reconcile can open the reminders.
    await run(-60, { daily: dailyDeps(), out: (l) => printed.push(l) }, record);
    expect(reminderTitles()).toEqual([`Post reminder: ${STEM} (instagram)`]);
    expect(gh.alertIssues().map((i) => i.body.split("\n")[0])).toEqual([
      "Run id: 31",
      "Run id: 32",
    ]);
    expect(store.commits).toEqual(["chore(posts-state): daily steps done"]);
    expect(await store.read(STEM)).toBeNull(); // PST-07: a reminder is not a state
    const marks = JSON.parse(store.tokensText ?? "{}").steps_on;
    expect(marks).toMatchObject({ "missed-slots": "2026-11-26", trust: "2026-11-26" });
    expect(marks["unmerged-records"]).toBeUndefined(); // the publish job has no statuses: read
    expect(ig.calls).toEqual([]);
    expect(yt.calls).toEqual([]);

    const writes = [...gh.writes];
    const commits = [...store.commits];
    const tokens = store.tokensText;
    await run(-45, { daily: dailyDeps(), out: (l) => printed.push(l) }, record);
    expect(gh.writes).toEqual(writes);
    expect(store.commits).toEqual(commits);
    expect(store.tokensText).toBe(tokens);

    // No token, signed URL, session URI or URL in the output, the issues or the state files.
    const shown = printed.filter((l) => !l.startsWith("::add-mask::")).join("\n"); // masked first
    expect(shown).not.toMatch(/https?:\/\//);
    for (const secret of Object.values(SECRETS)) {
      expect(shown).not.toContain(secret);
      for (const issue of gh.issues) expect(issue.body).not.toContain(secret);
      expect(store.tokensText ?? "").not.toContain(secret);
    }
  });
  it("PST-11 repeated scheduler runs the same day refresh the YouTube token once, and the Instagram check without META secrets stays unmarked", async () => {
    const urls: string[] = [];
    const fetch = async (url: string): Promise<Response> => {
      urls.push(url);
      return url === "https://oauth2.googleapis.com/token"
        ? Response.json({
            access_token: "yt-access",
            scope:
              "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
          })
        : new Response("{}", { status: 200 });
    };
    const daily = {
      ...dailyDeps(),
      fetch,
      secrets: {
        igAccessToken: "ig-token",
        ytClientId: "yt-id",
        ytClientSecret: "yt-secret",
        ytRefreshToken: "yt-refresh",
      },
    };
    for (const minutes of [-60, -45, -30, -15]) await run(minutes, { daily });
    expect(urls.filter((u) => u === "https://oauth2.googleapis.com/token")).toHaveLength(1);
    expect(urls.some((u) => u.includes("debug_token"))).toBe(false);
    const marks = JSON.parse(store.tokensText ?? "{}").steps_on;
    expect(marks["tokens:youtube"]).toBe("2026-11-26");
    expect(marks["tokens:instagram"]).toBeUndefined();
    expect(store.commits.filter((c) => c.includes("token expiry"))).toHaveLength(1);
  });
  it("PST-11 a reconcile error is logged with status and code only and does not stop publishing", async () => {
    gh.listWorkflowRuns = async () => {
      throw new ApiError("GitHub", 500, "boom");
    };
    await run(5, { daily: dailyDeps() });
    expect(log.join("\n")).toContain(
      "reconcile cancelled-runs: error (http_status=500, code=boom)",
    );
    expect(ig.calls).not.toEqual([]);
  });
  it("PST-11 a rejected state push in the reconcile stops the run before any publish step and alerts", async () => {
    store.failPushes = 1;
    await expect(run(5, { daily: dailyDeps() })).rejects.toBeInstanceOf(StatePushError);
    expect(ig.calls).toEqual([]);
    expect(yt.calls).toEqual([]);
    expect(gh.alertIssues()).toHaveLength(1);
  });
  it("PST-11 a dry run reconciles without a single write", async () => {
    gh.workflowRuns.set("posts-daily.yml", [cancelled(32)]);
    await run(-60, { daily: dailyDeps(), dryRun: true }, makeRecord({ ai_label: true }));
    expect(gh.writes).toEqual([]);
    expect(store.commits).toEqual([]);
    expect(store.tokensText).toBeNull();
  });
});

describe("PST-15 and PST-12 ai_label on a missed slot", () => {
  // The reminder fallback: Instagram and TikTok without their API AI labels (#375).
  beforeEach(() => {
    labelApi = ["youtube"];
  });
  it("PST-15 PST-12 a missed ai_label slot ensures one reminder per platform, keeps the status and never repeats", async () => {
    const record = igOnly({ ai_label: true });
    await run(120, {}, record);
    expect(reminderTitles()).toEqual([`Post reminder: ${STEM} (instagram)`]);
    expect(await store.read(STEM)).toBeNull(); // not skipped, no state: the owner posts by hand
    expect(gh.alertIssues()).toEqual([]);
    expect(ig.calls).toEqual([]);
    const writes = gh.writes.length;
    await run(135, {}, record);
    expect(gh.writes).toHaveLength(writes);
  });
  it("PST-15 PST-12 missed ai_label slot: YouTube skipped with one alert, Instagram reminder, no YouTube reminder", async () => {
    const record = makeRecord({ ai_label: true });
    await run(120, {}, record);
    expect(reminderTitles()).toEqual([`Post reminder: ${STEM} (instagram)`]);
    expect(gh.alertIssues().filter((i) => i.title.includes("(youtube)"))).toHaveLength(1);
    expect(gh.alertIssues()).toHaveLength(1);
    expect((await stateOf())?.youtube?.status).toBe("skipped");
    expect((await stateOf())?.instagram).toBeUndefined();
    expect(yt.count("upload")).toBe(0);
    const writes = gh.writes.length;
    const state = JSON.stringify(await store.read(STEM));
    await run(135, {}, record);
    expect(gh.writes).toHaveLength(writes);
    expect(JSON.stringify(await store.read(STEM))).toBe(state);
  });
  it("PST-15 PST-24 a reminder the owner closed is not opened again", async () => {
    const record = igOnly({ ai_label: true });
    await run(5, {}, record);
    for (const issue of gh.issues) issue.state = "closed";
    const writes = gh.writes.length;
    await run(10, {}, record);
    expect(gh.writes).toHaveLength(writes);
  });
});

describe("PST-17 PST-10 reminders are checked and ensured once per run", () => {
  // The reminder fallback: Instagram and TikTok without their API AI labels (#375).
  beforeEach(() => {
    labelApi = ["youtube"];
  });
  it("PST-17 a due ai_label run searches for each reminder once (the reconcile ensured it, the due path does not)", async () => {
    let searches = 0;
    const find = gh.findIssueByTitle.bind(gh);
    gh.findIssueByTitle = async (...args) => {
      searches++;
      return find(...args);
    };
    const record = igOnly({ ai_label: true });
    await run(5, {}, record);
    expect(searches).toBe(1); // instagram only: YouTube posts automatically
    expect((await stateOf())?.instagram).toBeUndefined();
  });
  it("PST-17 a record whose post time is more than 48 hours ago is not searched", async () => {
    let searches = 0;
    const find = gh.findIssueByTitle.bind(gh);
    gh.findIssueByTitle = async (...args) => {
      searches++;
      return find(...args);
    };
    await run(60 * 49, {}, igOnly({ ai_label: true }));
    expect(searches).toBe(0);
    expect(gh.issues).toEqual([]);
    await run(60 * 47, {}, igOnly({ ai_label: true }));
    expect(searches).toBe(1);
  });
  it("PST-17 PST-10 no reminder for a record that fails the approval check", async () => {
    gh.pulls = [];
    await run(-60, {}, igOnly({ ai_label: true }));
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
    await run(-60, {}, igOnly({ ai_label: true }));
    expect(must(gh.issues.find((i) => i.number === 7)).state).toBe("closed");
    expect(gh.comments).toHaveLength(1);
  });
});

describe("PST-12 the scheduler sweeps a missed slot of any age", () => {
  it("PST-12 a slot older than 24 hours is set to skipped with an alert by the scheduler", async () => {
    await run(60 * 24 * 3);
    const state = await stateOf();
    expect(state?.instagram?.status).toBe("skipped");
    expect(state?.youtube?.status).toBe("skipped");
    expect(gh.alertIssues().map((i) => i.title)).toEqual([
      `Post alert: ${STEM} (instagram)`,
      `Post alert: ${STEM} (youtube)`,
    ]);
    expect(ig.calls).toEqual([]);
  });
});

describe("PST-24 an alert closes by itself after a later success", () => {
  const alert = (number: number, title: string, label: string, body = "x") => ({
    number,
    state: "open",
    title,
    body,
    labels: [label],
  });
  const noLeak = (): void => {
    for (const comment of gh.comments) {
      expect(comment).not.toMatch(/https?:\/\//);
      for (const secret of Object.values(SECRETS)) expect(comment).not.toContain(secret);
    }
  };

  it("PST-24 (a) the failed-upload alert of a platform closes when it becomes published; the other platform's alert and a human's issue stay", async () => {
    gh.issues.push(
      alert(7, `Post alert: ${STEM} (instagram)`, "post-alert"),
      alert(8, `Post alert: ${STEM} (youtube)`, "post-alert"),
      alert(9, `Post alert: ${STEM} (instagram)`, "human-label"), // same title, not our label
    );
    yt.uploadFails = new ApiError("YouTube", 400, "bad");
    await run(5);
    const by = (n: number) => must(gh.issues.find((i) => i.number === n));
    expect((await stateOf())?.instagram?.status).toBe("published");
    expect(by(7).state).toBe("closed");
    expect(by(9).state).toBe("open");
    expect(gh.comments.filter((c) => c.startsWith("Fixed:"))).toHaveLength(1);
    expect(gh.comments.join("\n")).toContain("instagram post is published");
    noLeak();
    const writes = gh.writes.length;
    const count = gh.issues.length;
    await run(10);
    expect(gh.writes.slice(writes).filter((w) => w.includes("#7"))).toEqual([]);
    expect(by(7).state).toBe("closed"); // never reopened
    expect(
      gh.issues.filter((i) => i.title.includes("(instagram)") && i.state === "open"),
    ).toHaveLength(1);
    expect(count).toBeGreaterThan(0);
  });

  it("PST-24 (d) the record-not-merged alert closes when the record is published; an ops-security and a cancelled-run alert are never closed", async () => {
    gh.issues.push(
      alert(7, `${STEM}: record not merged at post time`, "post-alert"),
      alert(8, "Ops security: workflow-push-abc1234 (all)", "ops-security"),
      alert(9, "Post alert: run-11 (all)", "post-alert", "Run id: 11"),
    );
    await run(5);
    const by = (n: number) => must(gh.issues.find((i) => i.number === n));
    expect(by(7).state).toBe("closed");
    expect(by(8).state).toBe("open");
    expect(by(9).state).toBe("open");
    noLeak();
    const writes = gh.writes.length;
    await run(10);
    expect(gh.writes).toHaveLength(writes);
    expect(by(7).state).toBe("closed");
  });

  it("PST-24 a failing close (503) is logged with status and code, and the run still publishes and exits clean", async () => {
    gh.issues.push(alert(7, `Post alert: ${STEM} (instagram)`, "post-alert"));
    gh.updateIssue = async () => {
      throw new ApiError("GitHub", 503, "unavailable");
    };
    const report = await run(5);
    expect(log.join("\n")).toContain("close alert: error (http_status=503, code=unavailable)");
    expect(report.failures).toBe(0);
    expect(report.errors).toBe(0);
    expect((await stateOf())?.instagram?.status).toBe("published");
    expect((await stateOf())?.youtube?.status).toBe("published");
  });
  it("PST-24 (d) the record-not-merged alert stays open while nothing is published", async () => {
    gh.issues.push(alert(7, `${STEM}: record not merged at post time`, "post-alert"));
    ig.createFails = new ApiError("Instagram", 400, "100");
    yt.uploadFails = new ApiError("YouTube", 400, "bad");
    await run(5);
    expect(must(gh.issues.find((i) => i.number === 7)).state).toBe("open");
  });
});

describe("PST-11 PST-12 P15 a record at 12:00", () => {
  // 12:00 São Paulo is 15:00 UTC, 7 h before the 19:00 slot of `at(0)`.
  const noon = () => makeRecord({ time: "12:00" });
  it("PST-11 P15 publishes a 12:00 record at 12:05 and not at 11:55", async () => {
    await run(-425, {}, noon());
    expect(ig.count("publish")).toBe(0);
    await run(-415, {}, noon());
    expect(ig.count("publish")).toBe(1);
    expect(yt.count("upload")).toBe(1);
  });
  it("PST-12 P15 a 12:00 record is still published at 13:30 (the window end is inside)", async () => {
    await run(-330, {}, noon());
    expect(ig.count("publish")).toBe(1);
  });
  it("PST-12 P15 a 12:00 record is skipped after 13:30 and never published late", async () => {
    const late = await run(-329, {}, noon()); // 13:31
    expect(ig.count("publish")).toBe(0);
    expect(yt.count("upload")).toBe(0);
    expect(late.failures).toBeGreaterThan(0);
    expect((await stateOf())?.instagram?.status).toBe("skipped");
  });
  it("PST-11 P15 the record-not-merged alert uses the time of the record in the PR", async () => {
    const pr = { ...must(gh.pulls[0]), number: 40, state: "open", merged_at: null };
    gh.openPulls = [pr];
    gh.pullFiles.set(40, [{ filename: RECORD_PATH, status: "added" }]);
    gh.getFileText = async () => JSON.stringify(noon());
    await run(-415, { files: [] }); // 12:05
    expect(gh.alertIssues()).toHaveLength(1);
    gh.issues = [];
    await run(5, { files: [] }); // 19:05: the 12:00 slot is long over
    expect(gh.alertIssues()).toEqual([]);
  });
});
