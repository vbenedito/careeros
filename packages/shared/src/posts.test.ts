import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildUtmLink,
  cronCovers,
  cronLines,
  effectiveStatus,
  isAllowedPostTime,
  isInsideWindow,
  isPostDay,
  isSlotMissed,
  POST_DAYS,
  POST_TIME,
  POST_TIME_MAX,
  POST_TIME_MIN,
  POST_TIME_STEP_MIN,
  PostRecordSchema,
  PostStateSchema,
  recordStem,
  slidingWindowSteps,
  slotInstant,
  slotState,
  twoPointerSteps,
  type ValidateRecordContext,
  VIDEO_TEMPLATES,
  VideoSpecSchema,
  validateRecord,
} from "./posts";

/** Synthetic record in the PST-04 shape. 2030-01-01 is a Tuesday. */
const valid = () => ({
  schema: 1,
  slug: "restart-after-gap",
  date: "2030-01-01",
  time: "19:00",
  timezone: "America/Sao_Paulo",
  pillar: "restart",
  format: "steps",
  video: {
    release: "post-2030-01-01-restart-after-gap",
    asset: "2030-01-01-restart-after-gap.mp4",
    sha256: "a".repeat(64),
  },
  music_license: "license-ref",
  ai_label: false,
  platforms: {
    instagram: {
      status: "ready",
      caption: "c",
      hashtags: ["#a"],
      link: null,
      alt_text: "alt",
      text_version: "t",
    },
    youtube: {
      status: "ready",
      title: "T",
      caption: "c",
      hashtags: [],
      link: null,
      alt_text: null,
      text_version: "t",
    },
    linkedin: {
      status: "draft",
      caption: "",
      hashtags: [],
      link: null,
      alt_text: null,
      text_version: "",
    },
  },
});

/** The same record on another date, with the video names that follow the stem. */
const onDate = (date: string, over: Record<string, unknown> = {}) => {
  const record = valid();
  record.video.release = `post-${date}-restart-after-gap`;
  record.video.asset = `${date}-restart-after-gap.mp4`;
  return { ...record, date, ...over };
};

const context = (over: Partial<ValidateRecordContext> = {}): ValidateRecordContext => ({
  path: "posts/2030/2030-01-01-restart-after-gap.json",
  existingSlugs: [],
  now: new Date("2029-12-20T12:00:00Z"),
  ...over,
});

const codes = (record: unknown, ctx = context()) =>
  validateRecord(record, ctx).map((failure) => failure.code);

describe("posts schemas (PST-04, PST-07)", () => {
  it("PST-04 accepts a valid record and rejects unknown keys at every level", () => {
    expect(PostRecordSchema.safeParse(valid()).success).toBe(true);
    expect(PostRecordSchema.safeParse({ ...valid(), extra: 1 }).success).toBe(false);
    const nested = valid();
    Object.assign(nested.platforms.instagram, { token: "x" });
    expect(PostRecordSchema.safeParse(nested).success).toBe(false);
    const video = valid();
    Object.assign(video.video, { extra: 1 });
    expect(PostRecordSchema.safeParse(video).success).toBe(false);
    expect(PostRecordSchema.safeParse({ ...valid(), platforms: { facebook: {} } }).success).toBe(
      false,
    );
  });

  it("PST-04 rejects a wrong version, timezone, slug, hash and a title outside YouTube", () => {
    for (const bad of [
      { schema: 2 },
      { timezone: "UTC" },
      { slug: "one" },
      { slug: "Has-Capitals" },
      { slug: "a-b-c-d-e" },
      { slug: "abcdefghij-abcdefghij-abcdefghij" },
      { video: { release: "r", asset: "a", sha256: "xyz" } },
    ]) {
      expect(PostRecordSchema.safeParse({ ...valid(), ...bad }).success).toBe(false);
    }
    const titled = valid();
    Object.assign(titled.platforms.instagram, { title: "no" });
    expect(PostRecordSchema.safeParse(titled).success).toBe(false);
    const noTitle = valid();
    Reflect.deleteProperty(noTitle.platforms.youtube, "title");
    expect(PostRecordSchema.safeParse(noTitle).success).toBe(false);
  });

  it("PST-07 accepts a state file and rejects unknown keys and a bad status", () => {
    const entry = {
      status: "published",
      attempts: 1,
      platform_id: "123",
      url: "https://example.test/p/1",
      published_at: "2030-01-01T19:02:00-03:00",
      issue: null,
      error: null,
      metrics: { read_on: "2030-01-08", values: { Views: 10, Saves: null } },
    };
    const state = { schema: 1, platforms: { instagram: entry } };
    expect(PostStateSchema.safeParse(state).success).toBe(true);
    expect(PostStateSchema.safeParse({ ...state, extra: 1 }).success).toBe(false);
    expect(
      PostStateSchema.safeParse({
        schema: 1,
        platforms: { instagram: { ...entry, status: "ready" } },
      }).success,
    ).toBe(false);
    expect(
      PostStateSchema.safeParse({
        schema: 1,
        platforms: { instagram: { ...entry, published_at: "2030-01-01T19:02:00" } },
      }).success,
    ).toBe(false);
  });
});

describe("posts helpers (PST-05, PST-07)", () => {
  it("PST-05 builds the goals-and-KPIs link for each platform", () => {
    expect(buildUtmLink("linkedin", "restart-after-gap")).toBe(
      "https://careeros-taupe.vercel.app/?utm_source=linkedin&utm_medium=social&utm_campaign=restart-after-gap",
    );
    expect(buildUtmLink("tiktok", "restart-after-gap")).toContain("utm_source=tiktok&");
    expect(() => buildUtmLink("tiktok", "Bad Slug")).toThrow(RangeError);
  });

  it("PST-04 the stem is date plus slug", () => {
    expect(recordStem(valid())).toBe("2030-01-01-restart-after-gap");
  });

  it("PST-07 the effective status is the state status, else the record status", () => {
    const record = PostRecordSchema.parse(valid());
    const state = PostStateSchema.parse({
      schema: 1,
      platforms: {
        instagram: {
          status: "queued",
          attempts: 1,
          platform_id: null,
          url: null,
          published_at: null,
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    expect(effectiveStatus(record, state, "instagram")).toBe("queued");
    expect(effectiveStatus(record, state, "youtube")).toBe("ready");
    expect(effectiveStatus(record, null, "instagram")).toBe("ready");
    expect(effectiveStatus(record, null, "tiktok")).toBeNull();
  });
});

describe("slot rules (PST-12)", () => {
  const slot = { date: "2030-01-01", time: "19:00", timezone: "America/Sao_Paulo" };

  it("PST-12 turns a São Paulo time into the right UTC instant", () => {
    expect(slotInstant("2030-01-01", "19:00").toISOString()).toBe("2030-01-01T22:00:00.000Z");
  });

  it("PST-12 settles the offset in a DST zone (second pass)", () => {
    // New York springs forward on 2030-03-10 at 02:00: 01:30 is still UTC-5.
    expect(slotInstant("2030-03-10", "01:30", "America/New_York").toISOString()).toBe(
      "2030-03-10T06:30:00.000Z",
    );
    // 03:30 the same day is UTC-4.
    expect(slotInstant("2030-03-10", "03:30", "America/New_York").toISOString()).toBe(
      "2030-03-10T07:30:00.000Z",
    );
    // Falls back on 2030-11-03: 00:30 is still UTC-4, 12:00 is UTC-5.
    expect(slotInstant("2030-11-03", "00:30", "America/New_York").toISOString()).toBe(
      "2030-11-03T04:30:00.000Z",
    );
    expect(slotInstant("2030-11-03", "12:00", "America/New_York").toISOString()).toBe(
      "2030-11-03T17:00:00.000Z",
    );
  });

  it("PST-12 the window across midnight UTC keeps the local date and weekday", () => {
    // 22:00 São Paulo on Tuesday 2030-01-01 is 01:00 UTC on Wednesday 2030-01-02.
    const late = { ...slot, time: "22:00" };
    expect(slotInstant(late.date, late.time).toISOString()).toBe("2030-01-02T01:00:00.000Z");
    expect(isPostDay("2030-01-01")).toBe(true);
    expect(isInsideWindow(late, new Date("2030-01-02T01:30:00Z"))).toBe(true);
    expect(isInsideWindow(late, new Date("2030-01-02T02:30:00Z"))).toBe(true);
    expect(isInsideWindow(late, new Date("2030-01-02T02:31:00Z"))).toBe(false);
  });

  it("PST-12 is future before the time, due inside the window, missed after it", () => {
    expect(slotState(slot, new Date("2030-01-01T21:59:59Z"))).toBe("future");
    expect(slotState(slot, new Date("2030-01-01T22:00:00Z"))).toBe("due");
    expect(slotState(slot, new Date("2030-01-01T23:30:00Z"))).toBe("due");
    expect(slotState(slot, new Date("2030-01-01T23:30:01Z"))).toBe("missed");
    expect(isSlotMissed(slot, new Date("2030-01-02T10:00:00Z"))).toBe(true);
    expect(isSlotMissed(slot, new Date("2030-01-01T22:10:00Z"))).toBe(false);
  });

  it("PST-09 knows POST_DAYS (every day, P13) and POST_TIME", () => {
    expect(POST_DAYS).toHaveLength(7);
    for (const date of ["2030-01-01", "2030-01-02", "2030-01-05", "2030-01-06"]) {
      expect(isPostDay(date)).toBe(true);
    }
    expect(POST_TIME).toBe("19:00");
    expect(isAllowedPostTime(POST_TIME)).toBe(true);
  });

  it("PST-09 P15 the time grid is 08:00 to 21:00 in 15-minute steps", () => {
    expect([POST_TIME_MIN, POST_TIME_MAX, POST_TIME_STEP_MIN]).toEqual(["08:00", "21:00", 15]);
    for (const time of ["08:00", "08:15", "12:00", "19:00", "20:45", "21:00"]) {
      expect(isAllowedPostTime(time)).toBe(true);
    }
    for (const time of ["07:45", "21:15", "12:10", "08:05", "7:45", "12:00:00", "24:00", ""]) {
      expect(isAllowedPostTime(time)).toBe(false);
    }
  });
});

describe("validateRecord (PST-09)", () => {
  it("PST-09 passes a valid record", () => {
    expect(validateRecord(valid(), context())).toEqual([]);
  });

  it("PST-09 reports schema errors with the field path, and unknown keys", () => {
    const failures = validateRecord({ ...valid(), extra: 1, slug: "x" }, context());
    expect(failures.every((failure) => failure.code === "schema")).toBe(true);
    expect(failures.length).toBeGreaterThanOrEqual(2);
    expect(failures.some((failure) => failure.message.startsWith("slug"))).toBe(true);
    expect(codes("not an object")).toEqual(["schema"]);
  });

  it("PST-09 fails when the stem or the year folder does not match date and slug", () => {
    expect(codes(valid(), context({ path: "posts/2030/2030-01-01-other-slug.json" }))).toEqual([
      "stem",
    ]);
    expect(
      codes(valid(), context({ path: "posts/2029/2030-01-01-restart-after-gap.json" })),
    ).toEqual(["stem"]);
  });

  it("PST-09 fails when video.release or video.asset do not follow the stem", () => {
    const release = valid();
    release.video.release = "post-2030-01-01-other";
    expect(codes(release)).toEqual(["stem"]);
    const asset = valid();
    asset.video.asset = "a.mp4";
    expect(codes(asset)).toEqual(["stem"]);
  });

  it("PST-09 fails on a reused slug", () => {
    expect(codes(valid(), context({ existingSlugs: ["other-idea", "restart-after-gap"] }))).toEqual(
      ["duplicate-slug"],
    );
  });

  it("PST-09 P13 fails when another record is already on the same date", () => {
    expect(codes(valid(), context({ existingDates: ["2030-01-01"] }))).toEqual(["date-taken"]);
    expect(codes(valid(), context({ existingDates: ["2029-12-31", "2030-01-02"] }))).toEqual([]);
    expect(codes(valid(), context({ existingDates: [] }))).toEqual([]);
  });

  it("PST-09 fails on an empty required field of a ready platform only", () => {
    const record = valid();
    record.platforms.instagram.caption = " ";
    record.platforms.youtube.title = "";
    const failures = validateRecord(record, context());
    expect(failures.map((f) => `${f.platform}:${f.code}`)).toEqual([
      "instagram:empty-field",
      "youtube:empty-field",
    ]);
    // The linkedin entry is a draft with empty fields and does not fail.
  });

  it("PST-05 fails a typed link that differs from the generated one, and any YouTube link", () => {
    const record = valid();
    Object.assign(record.platforms.instagram, {
      link: `${buildUtmLink("instagram", "restart-after-gap")}&x=1`,
    });
    expect(codes(record)).toEqual(["link"]);
    const wrongSource = valid();
    Object.assign(wrongSource.platforms.instagram, {
      link: buildUtmLink("tiktok", "restart-after-gap"),
    });
    expect(codes(wrongSource)).toEqual(["link"]);
    const exact = valid();
    Object.assign(exact.platforms.instagram, {
      link: buildUtmLink("instagram", "restart-after-gap"),
    });
    expect(codes(exact)).toEqual([]);
    const youtube = valid();
    Object.assign(youtube.platforms.youtube, { link: buildUtmLink("tiktok", "restart-after-gap") });
    expect(codes(youtube)).toEqual(["link"]);
  });

  it("PST-09 accepts any day (P11) and fails when the time is off the P15 grid", () => {
    const wednesday = onDate("2030-01-02");
    expect(
      codes(wednesday, context({ path: "posts/2030/2030-01-02-restart-after-gap.json" })),
    ).toEqual([]);
    expect(codes({ ...valid(), time: "20:10" })).toEqual(["time-slot"]);
    expect(codes({ ...valid(), time: "20:00" })).toEqual([]);
  });

  it("PST-09 P15 accepts the grid edges 08:00 and 21:00 and a 12:00 record", () => {
    for (const time of ["08:00", "12:00", "21:00"]) {
      expect(codes({ ...valid(), time })).toEqual([]);
    }
  });

  it("PST-09 P15 fails 07:45, 21:15 and 12:10 with the time-slot code", () => {
    for (const time of ["07:45", "21:15", "12:10"]) {
      expect(codes({ ...valid(), time })).toEqual(["time-slot"]);
    }
  });

  it("PST-09 P15 a later commit that changes the time fails with time-changed", () => {
    const moved = { ...valid(), time: "12:00" };
    expect(codes(moved, context({ baseTime: "19:00" }))).toEqual(["time-changed"]);
    expect(codes(moved, context({ baseTime: "12:00" }))).toEqual([]);
    expect(codes(valid(), context({ baseTime: "19:00" }))).toEqual([]);
    expect(codes(moved)).toEqual([]);
    expect(validateRecord(moved, context({ baseTime: "19:00" }))[0]?.message).toContain("new PR");
  });

  it("PST-04 P15 keeps an existing 19:00 record valid", () => {
    expect(codes(valid())).toEqual([]);
  });

  it("PST-09 fails when the time is already past, unless the check is turned off", () => {
    const after = context({ now: new Date("2030-01-01T22:00:00Z") });
    expect(codes(valid(), after)).toEqual(["past"]);
    expect(codes(valid(), context({ ...after, checkPast: false }))).toEqual([]);
    expect(codes(valid(), context({ now: new Date("2030-01-01T21:59:00Z") }))).toEqual([]);
  });

  it("PST-09 checks the measured asset values the caller passes", () => {
    const ok = { found: true, sha256: "a".repeat(64), width: 1080, height: 1920, durationS: 30 };
    expect(codes(valid(), context({ asset: ok }))).toEqual([]);
    expect(codes(valid(), context({ asset: { ...ok, found: false } }))).toEqual(["asset-missing"]);
    expect(codes(valid(), context({ asset: { ...ok, sha256: "b".repeat(64) } }))).toEqual([
      "asset-sha256",
    ]);
    expect(codes(valid(), context({ asset: { ...ok, width: 1920, height: 1080 } }))).toEqual([
      "video-size",
    ]);
    expect(codes(valid(), context({ asset: { ...ok, durationS: 19 } }))).toEqual([
      "video-duration",
    ]);
    expect(codes(valid(), context({ asset: { ...ok, durationS: 46 } }))).toEqual([
      "video-duration",
    ]);
    expect(codes(valid(), context({ asset: { ...ok, durationS: 45 } }))).toEqual([]);
  });

  it("PST-09 returns every failure at once", () => {
    const record = onDate("2030-01-02", { time: "20:10" });
    expect(codes(record, context({ existingSlugs: ["restart-after-gap"] }))).toEqual([
      "stem",
      "duplicate-slug",
      "time-slot",
    ]);
  });
});

describe("P7 and P8: render and music_license", () => {
  it("PST-04 accepts a record with a render name and an original music seed", () => {
    const record = {
      ...valid(),
      render: "v02_restart_after_gap",
      music_license: "original:careeros_music:42",
    };
    expect(PostRecordSchema.safeParse(record).success).toBe(true);
  });
  it("PST-04 keeps a record without render valid", () => {
    expect(PostRecordSchema.safeParse(valid()).success).toBe(true);
  });
  it("PST-04 rejects a bad render name with the render code", () => {
    for (const render of ["V02_x", "v2_x", "v02-x", "v02_X", "../v02_x", "v02_"]) {
      expect(codes({ ...valid(), render })).toContain("render");
    }
  });
  it("PST-04 rejects a malformed original music license with the music-license code", () => {
    for (const music_license of [
      "original:careeros_music:abc",
      "original:other:1",
      "original:careeros_music:",
      "original:",
      "",
    ]) {
      expect(codes({ ...valid(), music_license })).toContain("music-license");
    }
  });
});

describe("PST-38 video_spec", () => {
  const fixtures = resolve(import.meta.dirname, "../../../scripts/video/fixtures");
  const readJson = (name: string): unknown =>
    JSON.parse(readFileSync(resolve(fixtures, name), "utf8"));
  const recordFiles = readdirSync(fixtures).filter(
    (name) => name.endsWith(".json") && name !== "invalid-specs.json",
  );
  type Rec = ReturnType<typeof valid> & { video_spec?: unknown; render?: string };
  /** A narrated record (#375): AI label on and "Made with AI" in the ready captions. */
  const labeled = () => {
    const r = valid();
    r.ai_label = true;
    r.platforms.instagram.caption = "c Made with AI";
    r.platforms.youtube.caption = "c Made with AI";
    return r;
  };
  const withSpec = (spec: unknown, extra: Record<string, unknown> = {}): Rec =>
    ({
      ...labeled(),
      music_license: "original:careeros_music:7",
      video_spec: spec,
      ...extra,
    }) as Rec;
  const hook = [{ text: "Hook", accent: true }];

  it("PST-38 has one fixture record per template and each is a valid record", () => {
    const templates = recordFiles.map(
      (name) => (readJson(name) as { video_spec: { template: string } }).video_spec.template,
    );
    expect([...templates].sort()).toEqual([...VIDEO_TEMPLATES].sort());
    for (const name of recordFiles) {
      const result = PostRecordSchema.safeParse(readJson(name));
      expect(result.success, `${name}: ${JSON.stringify(result.error?.issues)}`).toBe(true);
    }
  });

  it("PST-38 rejects every case of invalid-specs.json with the video-spec code", () => {
    const cases = readJson("invalid-specs.json") as { name: string; video_spec: unknown }[];
    expect(cases.length).toBeGreaterThan(30);
    for (const { name, video_spec } of cases) {
      expect(VideoSpecSchema.safeParse(video_spec).success, name).toBe(false);
      const found = codes(withSpec(video_spec));
      expect(found.length, name).toBeGreaterThan(0);
      expect(new Set(found), name).toEqual(new Set(["video-spec"]));
    }
  });

  it("PST-38 accepts the extremes of each template", () => {
    const edge = [
      { template: "two_pointers", hook, nums: [0, 1, 2, 3, 4, 5, 6, 99], target: 99 + 6 },
      { template: "sliding_window", hook, word: "abcdefghia" },
      {
        template: "keyword_sheet",
        hook,
        pairs: Array.from({ length: 6 }, () => ({
          keyword: "k".repeat(22),
          pattern: `${"p".repeat(12)} ${"p".repeat(7)}`,
        })),
      },
      { template: "binary_race", hook, size: 1000 },
      { template: "binary_race", hook, size: 10_000_000 },
    ];
    for (const spec of edge) {
      const result = VideoSpecSchema.safeParse(spec);
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    }
  });

  it("PST-38 computes the walk of the renderer: two pointers and sliding window", () => {
    expect(twoPointerSteps([1, 3, 4, 6, 8, 11], 10)).toEqual([
      { left: 0, right: 5, sum: 12 },
      { left: 0, right: 4, sum: 9 },
      { left: 1, right: 4, sum: 11 },
      { left: 1, right: 3, sum: 9 },
      { left: 2, right: 3, sum: 10 },
    ]);
    expect(twoPointerSteps([1, 2, 3], 99)).toBeNull();
    const steps = slidingWindowSteps("abcabcbb");
    expect(steps.at(-1)).toMatchObject({ best: 3, bestStart: 0 });
    expect(steps.filter((s) => s.jumped).length).toBe(5);
  });

  it("PST-38 a record has render or video_spec, not both", () => {
    const spec = readJson("binary-race.json") as { video_spec: unknown };
    expect(codes(withSpec(spec.video_spec, { render: "v02_restart_after_gap" }))).toEqual([
      "render",
    ]);
    expect(codes(withSpec(spec.video_spec))).toEqual([]);
    // The older way stays valid, and so does a record that names neither (asset uploaded already).
    expect(codes({ ...valid(), render: "v02_restart_after_gap" })).toEqual([]);
    expect(codes(valid())).toEqual([]);
  });

  it("PST-38 a video_spec is rendered with the code-made music of P8", () => {
    const spec = (readJson("binary-race.json") as { video_spec: unknown }).video_spec;
    expect(codes(withSpec(spec, { music_license: "license-ref" }))).toEqual(["music-license"]);
    expect(codes(withSpec(spec, { music_license: "original:careeros_music:" }))).toEqual([
      "music-license",
    ]);
  });

  it("PST-38 the music seed has at most 18 digits and a whole number may be written 1000.0", () => {
    const spec = (readJson("binary-race.json") as { video_spec: unknown }).video_spec;
    const seed = (n: string) => ({ music_license: `original:careeros_music:${n}` });
    expect(codes(withSpec(spec, seed("9".repeat(18))))).toEqual([]);
    expect(codes(withSpec(spec, seed("9".repeat(19))))).toEqual(["music-license"]);
    expect(codes(withSpec(spec, seed("5\n")))).toEqual(["music-license"]);
    // JSON 1000.0 parses to the number 1000; the Python validator accepts it the same way.
    const parsed = JSON.parse(
      '{"template":"binary_race","hook":[{"text":"Hook","accent":true}],"size":1000.0}',
    );
    expect(VideoSpecSchema.safeParse(parsed).success).toBe(true);
  });

  it("PST-38 #375 a narrated video_spec record needs ai_label and Made with AI in ready captions", () => {
    const spec = (readJson("binary-race.json") as { video_spec: unknown }).video_spec;
    expect(codes(withSpec(spec))).toEqual([]);
    expect(codes(withSpec(spec, { ai_label: false }))).toEqual(["ai-label"]);
    const plain = valid();
    const rec = withSpec(spec, { platforms: plain.platforms });
    // instagram and youtube are ready with caption "c"; linkedin is a draft, so it is not checked
    expect(validateRecord(rec, context()).map((f) => [f.code, f.platform])).toEqual([
      ["made-with-ai", "instagram"],
      ["made-with-ai", "youtube"],
    ]);
    // a record without video_spec (a render script or an uploaded asset) is not narrated
    expect(codes(valid())).toEqual([]);
  });

  it("PST-38 is strict: an unknown key inside the spec or a field of another template fails", () => {
    const base = { template: "binary_race", hook, size: 5000 };
    expect(VideoSpecSchema.safeParse(base).success).toBe(true);
    expect(VideoSpecSchema.safeParse({ ...base, cmd: "rm -rf" }).success).toBe(false);
    expect(VideoSpecSchema.safeParse({ ...base, word: "abcabcbb" }).success).toBe(false);
    expect(codes(withSpec({ ...base, template: "shell" }))).toEqual(["video-spec"]);
  });
});

describe("PST-11 cronLines and cronCovers", () => {
  const now = new Date("2026-11-25T12:00:00Z");
  const days = ["Tuesday", "Thursday"];
  const zone = "America/Sao_Paulo";

  it("PST-11 for 19:00 Sao Paulo the lines fire on Tue and Thu from 22:07 to 23:22 UTC", () => {
    expect(cronLines("19:00", zone, days, now)).toEqual([
      "7,22 23 * * 2,4",
      "7,22,37,52 22 * * 2,4",
    ]);
  });
  it("PST-11 from 21:00 the part after midnight UTC moves to Wednesday and Friday", () => {
    expect(cronLines("21:00", zone, days, now)).toEqual(["7,22 1 * * 3,5", "7,22,37,52 0 * * 3,5"]);
  });
  it("PST-11 a window that straddles midnight UTC splits across two weekdays", () => {
    expect(cronLines("20:30", zone, days, now)).toEqual([
      "37,52 23 * * 2,4",
      "7,22,37,52 0 * * 3,5",
    ]);
  });
  it("PST-11 the lines cover the next slot", () => {
    const lines = cronLines("19:00", zone, days, now);
    expect(cronCovers(lines, slotInstant("2026-11-26", "19:00", zone))).toBe(true);
    expect(cronCovers(lines, slotInstant("2026-12-01", "19:00", zone))).toBe(true);
  });
  it("PST-23 a changed timezone offset makes the coverage check fail", () => {
    const lines = cronLines("19:00", zone, days, now);
    // Brazil had daylight saving time (UTC-2) until 2019: the same wall time is 21:00 UTC.
    expect(cronCovers(lines, slotInstant("2018-12-04", "19:00", zone))).toBe(false);
  });
  it("PST-23 a slot on another weekday is not covered", () => {
    const lines = cronLines("19:00", zone, days, now);
    expect(cronCovers(lines, slotInstant("2026-11-25", "19:00", zone))).toBe(false);
  });
  it("PST-11 P13 every day: one line per hour with the weekday field *", () => {
    const lines = cronLines("19:00", zone, POST_DAYS, now);
    expect(lines).toEqual(["7,22 23 * * *", "7,22,37,52 22 * * *"]);
    for (const date of ["2026-12-03", "2026-12-05", "2026-12-06"]) {
      expect(cronCovers(lines, slotInstant(date, "19:00", zone))).toBe(true);
    }
    expect(cronLines("20:30", zone, POST_DAYS, now)).toEqual([
      "37,52 23 * * *",
      "7,22,37,52 0 * * *",
    ]);
  });
  it("PST-11 rejects an unknown weekday and a bad time", () => {
    expect(() => cronLines("19:00", zone, ["Funday"], now)).toThrow();
    expect(() => cronLines("7pm", zone, days, now)).toThrow();
  });
});
