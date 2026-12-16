import { beforeEach, describe, expect, it } from "vitest";
import type { PostRecord } from "../../packages/shared/src/posts.ts";
import { ApiError } from "./mask.ts";
import { runScheduler, type SchedulerDeps, type SchedulerReport } from "./scheduler.ts";
import { MemoryStateStore } from "./state.ts";
import {
  at,
  FakeGitHub,
  FakeInstagram,
  FakeTiktok,
  FakeYoutube,
  goodProbe,
  makeRecord,
  makeTiktokRecord,
  must,
  recordFile,
  SECRETS,
  STEM,
  secretWriteFailure,
  VIDEO,
} from "./testkit.ts";

let gh: FakeGitHub;
let store: MemoryStateStore;
let ig: FakeInstagram;
let yt: FakeYoutube;
let tt: FakeTiktok;
let log: string[];

beforeEach(() => {
  gh = new FakeGitHub();
  store = new MemoryStateStore();
  ig = new FakeInstagram();
  yt = new FakeYoutube();
  tt = new FakeTiktok();
  log = [];
});

const run = (
  minutes: number,
  over: Partial<SchedulerDeps> = {},
  record: PostRecord = makeTiktokRecord(),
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
    ...over,
  });

const entry = async () => (await store.read(STEM))?.platforms.tiktok;
const queuedWith = (platform_id: string | null, attempts = 1) => ({
  schema: 1 as const,
  platforms: {
    tiktok: {
      status: "queued" as const,
      attempts,
      platform_id,
      url: null,
      published_at: null,
      issue: null,
      error: null,
      metrics: null,
    },
  },
});
const reminder = () => gh.issues.find((i) => i.labels.includes("post-reminder"));

describe("PST-16 TikTok Direct Post as a private video", () => {
  it("PST-16 a full run checks the creator, inits a private post with the caption and hashtags, uploads, and records published with no URL", async () => {
    await run(5);
    expect(tt.calls).toEqual(["session", "creator", "init", "upload", "wait"]);
    expect(tt.initTitles).toEqual(["Restart after a gap #careeros #leetcode"]);
    expect(tt.uploaded[0]).toEqual(VIDEO);
    expect(await entry()).toMatchObject({
      status: "published",
      platform_id: "v_pub_1",
      url: null,
      error: null,
    });
    expect(ig.calls).toEqual([]);
    expect(yt.calls).toEqual([]);
  });

  it("PST-16 the same run opens one post-reminder 'Make the TikTok post public' with the steps, and links it in the state", async () => {
    await run(5);
    const issue = must(reminder());
    expect(issue.title).toBe("Make the TikTok post public: restart-after-gap");
    expect(issue.body).toContain("Private account off");
    expect(issue.body).toContain("Everyone");
    expect(issue.body).toContain("back to private before the next post");
    expect(issue.body).toContain("TikTok URL:");
    expect((await entry())?.issue).toBe(issue.number);
    await run(20);
    expect(gh.issues.filter((i) => i.labels.includes("post-reminder"))).toHaveLength(1);
  });

  it("PST-19 a public post id in the status gives the URL and no reminder", async () => {
    tt.status = {
      status: "PUBLISH_COMPLETE",
      failReason: null,
      publicPostId: "7300000000000000000",
    };
    await run(5);
    expect((await entry())?.url).toBe("https://www.tiktok.com/@careeros/video/7300000000000000000");
    expect(reminder()).toBeUndefined();
  });

  it("PST-13 queued is pushed before init, and queued with the publish id before the upload", async () => {
    const seen: string[] = [];
    tt.onInit = () => seen.push(`init:${store.commits.join("|")}`);
    const upload = tt.upload.bind(tt);
    tt.upload = async (url, bytes) => {
      seen.push(`upload:${store.commits.join("|")}`);
      return upload(url, bytes);
    };
    await run(5);
    expect(seen[0]).toContain("tiktok queued");
    expect(seen[0]).not.toContain("queued with id");
    expect(seen[1]).toContain("tiktok queued with id");
  });

  it("PST-13 a rerun after a full run starts no second init or upload", async () => {
    await run(5);
    await run(20);
    expect(tt.count("init")).toBe(1);
    expect(tt.count("upload")).toBe(1);
  });

  it("PST-13 a run that finds queued with a publish id asks the status and never starts a second init", async () => {
    await store.write(STEM, queuedWith("v_pub_7"));
    await run(20);
    expect(tt.count("init")).toBe(0);
    expect(tt.count("upload")).toBe(0);
    expect(tt.count("status")).toBe(1);
    expect(await entry()).toMatchObject({ status: "published", platform_id: "v_pub_7" });
    expect(must(reminder()).title).toContain("Make the TikTok post public");
  });

  it("PST-13 a status that is still processing keeps queued with the id, without an alert", async () => {
    await store.write(STEM, queuedWith("v_pub_7"));
    tt.status = { status: "PROCESSING_UPLOAD", failReason: null, publicPostId: null };
    await run(20);
    expect(await entry()).toMatchObject({ status: "queued", platform_id: "v_pub_7" });
    expect(gh.issues).toEqual([]);
    expect(tt.count("init")).toBe(0);
  });

  it("PST-16 FAILED becomes failed with the reason code and one alert", async () => {
    await store.write(STEM, queuedWith("v_pub_7"));
    tt.status = { status: "FAILED", failReason: "file_format_check_failed", publicPostId: null };
    await run(20);
    expect(await entry()).toMatchObject({
      status: "failed",
      platform_id: "v_pub_7",
      error: { http_status: 200, code: "file_format_check_failed" },
    });
    expect(gh.alertIssues()).toHaveLength(1);
    expect(must(gh.alertIssues()[0]).body).toContain("file_format_check_failed");
  });

  it("PST-13 a queued post with no id (a run died before init) may start init again, once", async () => {
    await store.write(STEM, queuedWith(null));
    await run(20);
    expect(tt.count("init")).toBe(1);
    expect(await entry()).toMatchObject({ status: "published", platform_id: "v_pub_1" });
  });

  it("PST-13 an upload that fails asks TikTok: still processing keeps the id queued, and the next run only asks the status", async () => {
    tt.fails.set("upload", new Error("timeout"));
    tt.status = { status: "PROCESSING_UPLOAD", failReason: null, publicPostId: null };
    await run(5);
    expect(await entry()).toMatchObject({ status: "queued", platform_id: "v_pub_1" });
    expect(gh.alertIssues()).toHaveLength(1);
    tt.fails.clear();
    tt.status = { status: "PUBLISH_COMPLETE", failReason: null, publicPostId: null };
    await run(20);
    expect(tt.count("init")).toBe(1);
    expect(tt.count("upload")).toBe(1);
    expect((await entry())?.status).toBe("published");
  });

  it("PST-13 an upload that fails although TikTok already has the post is recorded as published", async () => {
    tt.fails.set("upload", new Error("timeout"));
    await run(5);
    expect(await entry()).toMatchObject({ status: "published", platform_id: "v_pub_1" });
  });
});

describe("PST-16 the creator-info check", () => {
  it("PST-16 a creator without SELF_ONLY is failed with an alert, and nothing is initialised", async () => {
    tt.creator = { ...tt.creator, privacyLevelOptions: ["PUBLIC_TO_EVERYONE"] };
    const report = await run(5);
    expect(tt.count("init")).toBe(0);
    expect(tt.count("upload")).toBe(0);
    expect(report.failures).toBe(1);
    expect(await entry()).toMatchObject({ status: "failed", error: { code: "no_self_only" } });
    expect(must(gh.alertIssues()[0]).body).toContain("SELF_ONLY");
    await run(20);
    expect(tt.count("init")).toBe(0);
  });

  it("PST-16 a video longer than max_video_post_duration_sec is failed with an alert", async () => {
    tt.creator = { ...tt.creator, maxDurationS: 20 };
    await run(5);
    expect(tt.count("init")).toBe(0);
    expect(await entry()).toMatchObject({ status: "failed", error: { code: "video_too_long" } });
    expect(must(gh.alertIssues()[0]).body).toContain("20 seconds");
  });

  it("PST-16 a creator-info error is an attempt failure that the next run retries, with no init in between", async () => {
    tt.fails.set("creator", new ApiError("TikTok", 429, "rate_limit_exceeded"));
    await run(5);
    expect(await entry()).toMatchObject({
      status: "queued",
      attempts: 1,
      error: { http_status: 429, code: "rate_limit_exceeded" },
    });
    expect(tt.count("init")).toBe(0);
    tt.fails.clear();
    await run(20);
    expect((await entry())?.status).toBe("published");
    expect((await entry())?.attempts).toBe(2);
  });
});

describe("PST-16 a private-account error", () => {
  it("PST-16 unaudited_client_can_only_post_to_private_accounts is failed with 'set the TikTok account to private' and no retry in the window", async () => {
    tt.fails.set(
      "init",
      new ApiError("TikTok", 403, "unaudited_client_can_only_post_to_private_accounts"),
    );
    await run(5);
    expect(await entry()).toMatchObject({
      status: "failed",
      attempts: 1,
      platform_id: null,
      error: { http_status: 403, code: "unaudited_client_can_only_post_to_private_accounts" },
    });
    const alert = must(gh.alertIssues()[0]);
    expect(alert.body).toContain("Set the TikTok account to private");
    expect(alert.body).toContain("no automatic retry");
    await run(20);
    await run(35);
    expect(tt.count("init")).toBe(1);
    expect(tt.count("upload")).toBe(0);
  });

  it("PST-18 the retry label allows one more init after the account is private again", async () => {
    tt.fails.set(
      "init",
      new ApiError("TikTok", 403, "unaudited_client_can_only_post_to_private_accounts"),
    );
    await run(5);
    tt.fails.clear();
    must(gh.alertIssues()[0]).labels.push("retry");
    await run(20);
    expect(tt.count("init")).toBe(2);
    expect((await entry())?.status).toBe("published");
  });

  it("PST-18 another init error is retried by the next run (nothing is public without an upload), then ends failed after MAX_ATTEMPTS", async () => {
    tt.fails.set("init", new ApiError("TikTok", 429, "spam_risk_too_many_posts"));
    await run(5);
    expect((await entry())?.status).toBe("queued");
    await run(20);
    await run(35);
    expect(tt.count("init")).toBe(3);
    expect(await entry()).toMatchObject({
      status: "failed",
      attempts: 3,
      error: { http_status: 429, code: "spam_risk_too_many_posts" },
    });
    expect(gh.alertIssues()).toHaveLength(1);
  });
});

describe("PST-36 hold on TikTok", () => {
  it("PST-36 a hold on the record PR before the run commits nothing and starts nothing, with one alert", async () => {
    must(gh.pulls[0]).labels = ["hold"];
    const report = await run(5);
    expect(report.failures).toBe(1);
    expect(tt.calls).toEqual([]);
    expect(await entry()).toBeUndefined();
    expect(gh.alertIssues()).toHaveLength(1);
    expect(must(gh.alertIssues()[0]).body).toContain("hold");
  });

  it("PST-36 a hold that appears right before init undoes the queued marker and never inits", async () => {
    let reads = 0;
    gh.onGetPull = () => {
      if (++reads === 3) must(gh.pulls[0]).labels = ["hold"]; // 1 approval, 2 hold before queued, 3 hold before init
    };
    await run(5);
    expect(tt.count("init")).toBe(0);
    expect(await entry()).toBeUndefined();
    expect(store.commits.some((c) => c.includes("held, restored"))).toBe(true);
    expect(gh.alertIssues()).toHaveLength(1);
  });

  it("PST-36 a held post is skipped when the window ends first", async () => {
    must(gh.pulls[0]).labels = ["hold"];
    await run(5);
    await run(100);
    expect(tt.calls).toEqual([]);
    expect((await entry())?.status).toBe("skipped");
  });
});

describe("PST-22.4 a failed write of a rotated refresh token", () => {
  it("PST-22.4 opens a token-expiry alert at once, stops before any upload, and fails the post", async () => {
    tt.fails.set("session", secretWriteFailure());
    const report = await run(5);
    expect(tt.count("init")).toBe(0);
    expect(tt.count("upload")).toBe(0);
    expect(report.failures).toBe(1);
    const token = must(gh.issues.find((i) => i.labels.includes("token-expiry")));
    expect(token.title).toBe("Token expiry: tiktok-refresh-token (tiktok)");
    expect(token.body).toContain("TIKTOK_REFRESH_TOKEN");
    expect(token.body).toContain("OPS_SECRETS_PAT");
    expect(await entry()).toMatchObject({
      status: "failed",
      error: { http_status: null, code: "secret_write_failed" },
    });
    await run(20);
    expect(gh.issues.filter((i) => i.labels.includes("token-expiry"))).toHaveLength(1);
  });

  it("PST-22.4 a failed write while asking the status keeps the publish id", async () => {
    await store.write(STEM, queuedWith("v_pub_7"));
    tt.fails.set("session", secretWriteFailure());
    await run(20);
    expect(await entry()).toMatchObject({ status: "failed", platform_id: "v_pub_7" });
    expect(tt.count("init")).toBe(0);
  });

  it("PST-22 a TikTok that is not configured fails only the TikTok post; Instagram still publishes", async () => {
    tt.fails.set("session", new ApiError("TikTok", null, "not_configured"));
    const base = makeRecord();
    await run(
      5,
      {},
      makeRecord({
        platforms: {
          instagram: must(base.platforms.instagram),
          tiktok: must(base.platforms.instagram),
        },
      }),
    );
    expect((await store.read(STEM))?.platforms.instagram?.status).toBe("published");
    expect((await entry())?.status).toBe("queued");
    expect(must(gh.alertIssues()[0]).body).toContain("code: not_configured");
  });
});

describe("PST-12 the window on TikTok", () => {
  it("PST-12 a TikTok post whose window ended unposted is skipped and never posted late", async () => {
    await run(100);
    expect(tt.calls).toEqual([]);
    expect((await entry())?.status).toBe("skipped");
  });

  it("PST-12 PST-13 a queued post that is complete at TikTok after the window is recorded, not skipped", async () => {
    await store.write(STEM, queuedWith("v_pub_7"));
    await run(100);
    expect(tt.count("init")).toBe(0);
    expect((await entry())?.status).toBe("published");
  });

  it("PST-12 a queued post that is still processing after the window ends failed (not skipped), with an alert", async () => {
    await store.write(STEM, queuedWith("v_pub_7"));
    tt.status = { status: "PROCESSING_UPLOAD", failReason: null, publicPostId: null };
    await run(100);
    expect(await entry()).toMatchObject({ status: "failed", error: { code: "not_public" } });
    expect(must(gh.alertIssues()[0]).body).toContain("TikTok app");
  });

  it("PST-12 H1 a window that closes before init skips it without calling init", async () => {
    await run(5, { clock: () => at(100) });
    expect(tt.count("init")).toBe(0);
    expect((await entry())?.status).toBe("skipped");
  });
});

describe("PST-15 and PST-13 around TikTok", () => {
  it("PST-15 #375 an ai_label record posts to TikTok automatically with the AI label", async () => {
    await run(5, {}, { ...makeTiktokRecord(), ai_label: true });
    expect(tt.count("init")).toBe(1);
    expect(tt.aiFlags).toEqual([true]);
  });

  it("PST-15 with POSTS_AI_LABEL_PLATFORMS=youtube an ai_label record is a reminder for TikTok", async () => {
    await run(5, { aiLabelPlatforms: ["youtube"] }, { ...makeTiktokRecord(), ai_label: true });
    expect(tt.calls).toEqual([]);
    expect(must(reminder()).body).toContain("AI label");
  });

  it("PST-10 an unmerged record is not posted to TikTok", async () => {
    gh.commit = { sha: "x".repeat(40), message: "not a merge" };
    await run(5);
    expect(tt.calls).toEqual([]);
    expect((await entry())?.status).toBe("failed");
  });

  it("PST-13 a push that fails stops the run before init", async () => {
    store.failPushes = 99;
    await expect(run(5)).rejects.toThrow("could not be pushed");
    expect(tt.count("init")).toBe(0);
    expect(tt.count("upload")).toBe(0);
  });

  it("PST-13 a dry run reads, prints the plan, and calls TikTok not at all", async () => {
    await run(5, { dryRun: true });
    expect(tt.calls).toEqual([]);
    expect(gh.writes).toEqual([]);
    expect(await entry()).toBeUndefined();
    expect(log.join("\n")).toContain("would publish");
    await store.write(STEM, queuedWith("v_pub_7"));
    await run(20, { dryRun: true });
    expect(tt.calls).toEqual([]);
    expect(log.join("\n")).toContain("would ask TikTok");
  });
});

describe("PST-20 TikTok output", () => {
  it("PST-20 the upload URL is masked before it is used and no token or URL is printed or put in an issue or the state", async () => {
    await run(5);
    const masks = log.filter((l) => l.startsWith("::add-mask::"));
    expect(masks).toContain(`::add-mask::${SECRETS.ttUpload}`);
    const plain = log.filter((l) => !l.startsWith("::add-mask::")).join("\n");
    for (const secret of [SECRETS.ttUpload, SECRETS.ttAccess, SECRETS.signedUrl]) {
      expect(plain).not.toContain(secret);
    }
    const everything = JSON.stringify([gh.issues, [...store.files.values()], store.commits]);
    for (const secret of [SECRETS.ttUpload, SECRETS.ttAccess]) {
      expect(everything).not.toContain(secret);
    }
  });
});

describe("PST-13 a retry after a failure that kept the publish id", () => {
  const failedWithId = async () => {
    await store.write(STEM, {
      schema: 1,
      platforms: { tiktok: { ...queuedWith("v_pub_7", 3).platforms.tiktok, status: "failed" } },
    });
    gh.issues.push({
      number: 50,
      state: "open",
      title: `Post alert: ${STEM} (tiktok)`,
      labels: ["post-alert", "retry"],
      body: "alert",
    });
  };

  it("PST-13 PUBLISH_COMPLETE for the stored id is recorded as published, with no second init", async () => {
    await failedWithId();
    await run(20);
    expect(tt.count("init")).toBe(0);
    expect(await entry()).toMatchObject({ status: "published", platform_id: "v_pub_7" });
  });

  it("PST-13 a post still processing refuses the retry, keeps the id and the label", async () => {
    await failedWithId();
    tt.status = { status: "PROCESSING_UPLOAD", failReason: null, publicPostId: null };
    await run(20);
    expect(tt.count("init")).toBe(0);
    expect(await entry()).toMatchObject({ status: "failed", platform_id: "v_pub_7" });
    expect(must(gh.issues.find((i) => i.number === 50)).labels).toContain("retry");
  });

  it("PST-13 an unknown status refuses the retry and keeps the id", async () => {
    await failedWithId();
    tt.fails.set("status", new ApiError("TikTok", 500, "internal"));
    await run(20);
    expect(tt.count("init")).toBe(0);
    expect(await entry()).toMatchObject({ status: "failed", platform_id: "v_pub_7" });
  });

  it("PST-13 only FAILED allows a new init", async () => {
    await failedWithId();
    tt.status = { status: "FAILED", failReason: "file_format_check_failed", publicPostId: null };
    let first = true;
    tt.onInit = () => {
      tt.status = { status: "PUBLISH_COMPLETE", failReason: null, publicPostId: null };
      first = false;
    };
    await run(20);
    expect(first).toBe(false);
    expect(tt.count("init")).toBe(1);
    expect((await entry())?.status).toBe("published");
  });

  it("PST-22.4 PST-13 after a failed write during resume, a retry asks the status first and posts nothing twice", async () => {
    await store.write(STEM, queuedWith("v_pub_7"));
    tt.fails.set("session", secretWriteFailure());
    await run(20);
    expect(await entry()).toMatchObject({ status: "failed", platform_id: "v_pub_7" });
    tt.fails.clear();
    must(gh.alertIssues()[0]).labels.push("retry");
    await run(25);
    expect(tt.count("init")).toBe(0);
    expect((await entry())?.status).toBe("published");
  });

  it("PST-36 a hold right before init does not use up the retry label", async () => {
    tt.fails.set(
      "init",
      new ApiError("TikTok", 403, "unaudited_client_can_only_post_to_private_accounts"),
    );
    await run(5);
    tt.fails.clear();
    must(gh.alertIssues()[0]).labels.push("retry");
    let reads = 0;
    gh.onGetPull = () => {
      if (++reads === 3) must(gh.pulls[0]).labels = ["hold"];
    };
    await run(20);
    expect(tt.count("init")).toBe(1);
    expect(must(gh.alertIssues()[0]).labels).toContain("retry");
  });
});
