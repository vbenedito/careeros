import { PostRecordSchema } from "@careeros/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { PostEntry } from "./posts";
import {
  allOut,
  autoMergeWhen,
  buildPostsTab,
  mergeEntries,
  parseTabParams,
  READ_ONLY_LINE,
  type TabParams,
} from "./posts-tab-view";
import type { RecordPr } from "./record-prs";

// "Today" in São Paulo: 2030-01-05 12:00.
const NOW = new Date("2030-01-05T15:00:00Z");

const platform = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  caption: "A caption",
  hashtags: ["#one", "#two"],
  link: null,
  alt_text: "Alt words",
  text_version: "t",
  ...extra,
});
const entryOf = (
  date: string,
  slug: string,
  platforms: Record<string, unknown>,
  state: PostEntry["state"] = null,
  extra: Record<string, unknown> = {},
): PostEntry => ({
  stem: `${date}-${slug}`,
  record: PostRecordSchema.parse({
    schema: 1,
    slug,
    date,
    time: "19:00",
    timezone: "America/Sao_Paulo",
    pillar: "your-real-week",
    format: "chart",
    video: {
      release: `post-${date}-${slug}`,
      asset: `${date}-${slug}.mp4`,
      sha256: "a".repeat(64),
    },
    music_license: "original:careeros_music:1",
    ai_label: false,
    platforms,
    ...extra,
  }),
  state,
  stateInvalid: false,
});
const published = (url: string | null = "https://example.test/p/x") => ({
  status: "published" as const,
  attempts: 1,
  platform_id: "id",
  url,
  published_at: "2030-01-03T22:00:00.000Z",
  issue: null,
  error: null,
  metrics: null,
});
const failed = {
  ...published(null),
  status: "failed" as const,
  published_at: null,
  error: { http_status: 400, code: "bad" },
};

const prOf = (entry: PostEntry, over: Partial<RecordPr> = {}): RecordPr => ({
  number: 11,
  stem: entry.stem,
  path: `posts/2030/${entry.stem}.json`,
  headSha: "a".repeat(40),
  blobSha: "b".repeat(40),
  openedAt: "2030-01-05T14:00:00Z",
  url: "https://github.com/vbenedito/careeros-ops/pull/11",
  held: false,
  check: "success",
  approved: true,
  approvedEarlier: false,
  entry,
  ...over,
});

const OPEN = entryOf("2030-01-08", "open-pr-post", {
  instagram: platform("ready"),
  youtube: platform("ready", { title: "Open PR title" }),
  tiktok: platform("draft"),
});
const HELD = entryOf("2030-01-09", "held-pr-post", { instagram: platform("ready") });
const MERGED = entryOf("2030-01-07", "merged-post", { instagram: platform("ready") });
const LIVE = entryOf(
  "2030-01-03",
  "live-post",
  { instagram: platform("ready"), youtube: platform("ready", { title: "Live title" }) },
  { schema: 1, platforms: { instagram: published(), youtube: failed } } as PostEntry["state"],
);
const OLD_FAIL = entryOf("2030-01-02", "failed-post", { instagram: platform("ready") }, {
  schema: 1,
  platforms: { instagram: failed },
} as PostEntry["state"]);

const params = (over: Partial<TabParams> = {}): TabParams => ({
  show: "upcoming",
  post: null,
  net: null,
  ...over,
});
const build = (
  p: Partial<TabParams>,
  prs: RecordPr[] = [prOf(OPEN), prOf(HELD, { held: true, number: 12 })],
) =>
  buildPostsTab({ main: [LIVE, MERGED, OLD_FAIL], prs, invalid: [], now: NOW, params: params(p) });

describe("RDS-40 list", () => {
  it("RDS-40 Upcoming: today or later and not published everywhere, soonest first, from main and open PRs", () => {
    const stems = build({}).rows.map((r) => r.stem);
    expect(stems).toEqual([MERGED.stem, OPEN.stem, HELD.stem]);
  });

  it("RDS-40 Published, Failed and All are newest first", () => {
    expect(build({ show: "published" }).rows.map((r) => r.stem)).toEqual([LIVE.stem]);
    expect(build({ show: "failed" }).rows.map((r) => r.stem)).toEqual([LIVE.stem, OLD_FAIL.stem]);
    expect(build({ show: "all" }).rows.map((r) => r.stem)).toEqual([
      HELD.stem,
      OPEN.stem,
      MERGED.stem,
      LIVE.stem,
      OLD_FAIL.stem,
    ]);
  });

  it("RDS-40 a row has when, title (YouTube title, else slug) and a status word per network", () => {
    const rows = build({ show: "all" }).rows;
    const open = rows.find((r) => r.stem === OPEN.stem);
    expect(open?.when).toBe("Tue, Jan 8, 19:00");
    expect(open?.title).toBe("Open PR title");
    expect(open?.cells.map((c) => `${c.name} ${c.word}`)).toEqual([
      "Instagram Scheduled",
      "TikTok Draft",
      "YouTube Scheduled",
    ]);
    expect(rows.find((r) => r.stem === MERGED.stem)?.title).toBe("merged-post");
  });

  it("RDS-40 a stem on main and in an open PR is one row, and main wins", () => {
    const { entries, unmergedStems } = mergeEntries([MERGED], [prOf(MERGED), prOf(OPEN)]);
    expect(entries.map((e) => e.stem)).toEqual([MERGED.stem, OPEN.stem]);
    expect([...unmergedStems]).toEqual([OPEN.stem]);
    const view = buildPostsTab({
      main: [MERGED],
      prs: [prOf(MERGED)],
      invalid: [],
      now: NOW,
      params: params({ post: MERGED.stem }),
    });
    expect(view.rows).toHaveLength(1);
    expect(view.selected?.prUrl).toBeNull();
    expect(view.selected?.readOnlyLine).toBe(READ_ONLY_LINE);
  });

  it("RDS-40 filters and rows are links; the current filter and row are marked", () => {
    const view = build({ show: "all", post: OPEN.stem });
    expect(view.filters.map((f) => [f.label, f.current])).toEqual([
      ["Upcoming", false],
      ["Published", false],
      ["Failed", false],
      ["All", true],
    ]);
    expect(view.filters[1]?.href).toBe("/admin/posts?show=published");
    expect(view.rows.filter((r) => r.current).map((r) => r.stem)).toEqual([OPEN.stem]);
    expect(view.rows[0]?.href).toBe(`/admin/posts?show=all&post=${HELD.stem}`);
    expect(build({ show: "published" }).emptyText).not.toBe("");
  });

  it("RDS-40 query parameters outside the allowed values fall back; an unknown stem selects nothing", () => {
    expect(parseTabParams({ show: "x", post: "../etc", net: "myspace" })).toEqual({
      show: "upcoming",
      post: null,
      net: null,
    });
    expect(parseTabParams({ show: ["failed"], post: OPEN.stem, net: "youtube" })).toEqual({
      show: "failed",
      post: OPEN.stem,
      net: "youtube",
    });
    expect(build({ post: "2030-01-08-no-such-post" }).selected).toBeNull();
  });
});

describe("RDS-42 post view", () => {
  const selected = (post: PostEntry, over: Partial<RecordPr> = {}, net: TabParams["net"] = null) =>
    buildPostsTab({
      main: [LIVE, MERGED],
      prs: [prOf(OPEN, over), prOf(HELD, { held: true, number: 12 })],
      invalid: [],
      now: NOW,
      params: params({ post: post.stem, net }),
      editing: true,
    }).selected;

  it("RDS-42 shows title, stem, format, pillar, video file, music line and date and time", () => {
    const v = selected(OPEN);
    expect(v).toMatchObject({
      title: "Open PR title",
      stem: OPEN.stem,
      format: "chart",
      pillar: "your-real-week",
      videoFile: `${OPEN.stem}.mp4`,
      musicLine: "Music: original. AI label: no.",
      date: "2030-01-08",
      time: "19:00",
    });
  });

  it("RDS-42 open PR steps: opened, check, review, auto-merge two hours before, published per network", () => {
    const v = selected(OPEN);
    expect(v?.steps.map((s) => [s.label, s.detail, s.word])).toEqual([
      ["PR opened", "2030-01-05 11:00", "Done"],
      ["Check", null, "Passed"],
      ["Marketing review", null, "Approved"],
      ["Auto-merge, Tue 17:00", null, "Waiting"],
      ["Published, Instagram", null, "Scheduled"],
      ["Published, TikTok", null, "Draft"],
      ["Published, YouTube", null, "Scheduled"],
    ]);
    expect(v?.prUrl).toBe("https://github.com/vbenedito/careeros-ops/pull/11");
    expect(v?.readOnlyLine).toBeNull();
  });

  it("RDS-41 RDS-42 two open PRs for one stem: the record and the steps come from the same (first) PR", () => {
    const v = buildPostsTab({
      main: [],
      prs: [prOf(OPEN, { number: 20 }), prOf(OPEN, { number: 19, held: true, check: "failure" })],
      invalid: [],
      now: NOW,
      params: params({ post: OPEN.stem }),
    }).selected;
    expect(v?.prUrl).toBe("https://github.com/vbenedito/careeros-ops/pull/11");
    expect(v?.steps[1]?.word).toBe("Passed");
    expect(v?.steps[3]?.word).toBe("Waiting");
  });

  it("RDS-42 a pending check without approval, a failed check and a missing check use their words", () => {
    const words = (over: Partial<RecordPr>) =>
      selected(OPEN, over)
        ?.steps.slice(1, 3)
        .map((s) => s.word);
    expect(words({ check: "pending", approved: false })).toEqual(["Pending", "Waiting"]);
    expect(words({ check: "failure" })).toEqual(["Failed", "Approved"]);
    expect(words({ check: "missing", approved: false })).toEqual(["Missing", "Waiting"]);
  });

  it("RDS-42 a held PR says Stopped (hold) at the auto-merge step", () => {
    const v = selected(HELD);
    expect(v?.steps.find((s) => s.label.startsWith("Auto-merge"))?.word).toBe("Stopped (hold)");
  });

  it("RDS-42 the auto-merge time is the post time minus AUTO_MERGE_LEAD_H, also across midnight", () => {
    expect(autoMergeWhen("2030-01-08", "19:00")).toBe("Tue 17:00");
    expect(autoMergeWhen("2030-01-08", "08:00")).toBe("Tue 06:00");
    expect(autoMergeWhen("2030-01-08", "01:30")).toBe("Mon 23:30");
  });

  it("RDS-42 network tabs: on, off and draft; caption count and limit; hashtags; alt text; link", () => {
    const v = selected(OPEN);
    expect(v?.networks.map((n) => [n.name, n.onWord, n.current])).toEqual([
      ["Instagram", "On", true],
      ["TikTok", "Draft", false],
      ["YouTube", "On", false],
    ]);
    const ig = v?.networks[0];
    expect(ig).toMatchObject({
      captionLabel: "Caption",
      count: "9 / 2200",
      hashtags: ["#one", "#two"],
      altText: "Alt words",
      title: null,
    });
    const yt = selected(OPEN, {}, "youtube")?.networks.find((n) => n.current);
    expect(yt).toMatchObject({
      platform: "youtube",
      title: "Open PR title",
      captionLabel: "Description",
      count: "9 / 5000",
      altText: null,
    });
    expect(selected(OPEN, {}, "youtube")?.networks[2]?.href).toBe(
      `/admin/posts?show=upcoming&post=${OPEN.stem}&net=youtube`,
    );
  });

  it("RDS-42 a skipped network is off; a caption over the limit is flagged", () => {
    const skip = entryOf("2030-01-10", "skip-post", {
      instagram: platform("skipped"),
      tiktok: platform("ready", { caption: "x".repeat(2300) }),
    });
    const v = buildPostsTab({
      main: [skip],
      prs: [],
      invalid: [],
      now: NOW,
      params: params({ post: skip.stem, net: "tiktok" }),
    }).selected;
    expect(v?.networks.map((n) => n.onWord)).toEqual(["Off", "On"]);
    expect(v?.networks[1]).toMatchObject({ overLimit: true, count: "2300 / 2200" });
  });

  it("RDS-42 the PR link must be a github.com address", () => {
    expect(selected(OPEN, { url: "https://evil.example/pull/1" })?.prUrl).toBeNull();
    expect(selected(OPEN, { url: "javascript:alert(1)" })?.prUrl).toBeNull();
  });

  it("RDS-42 a licensed music line names the licence", () => {
    const e = entryOf("2030-01-11", "licensed-post", { instagram: platform("ready") }, null, {
      music_license: "licence-ref-7",
      ai_label: true,
    });
    const v = buildPostsTab({
      main: [e],
      prs: [],
      invalid: [],
      now: NOW,
      params: params({ post: e.stem }),
    }).selected;
    expect(v?.musicLine).toBe("Music: licence-ref-7. AI label: yes.");
  });
});

describe("RDS-43 read only and errors", () => {
  it("RDS-43 a post on main or a published post is read-only; an open PR is not", () => {
    const line = (stem: string) =>
      buildPostsTab({
        main: [LIVE, MERGED],
        prs: [prOf(OPEN)],
        invalid: [],
        now: NOW,
        params: params({ post: stem }),
        editing: true,
      }).selected?.readOnlyLine;
    expect(line(MERGED.stem)).toBe("This post is merged. Change it on GitHub.");
    expect(line(LIVE.stem)).toBe("This post is merged. Change it on GitHub.");
    expect(line(OPEN.stem)).toBeNull();
    const merged = buildPostsTab({
      main: [MERGED],
      prs: [],
      invalid: [],
      now: NOW,
      params: params({ post: MERGED.stem }),
    }).selected;
    expect(merged?.prUrl).toBeNull();
    expect(merged?.steps.map((s) => s.word)).toContain("Merged");
  });

  it("RDS-43 invalid files are listed by name; the view has no HTTP detail beyond the status", () => {
    const view = buildPostsTab({
      main: [],
      prs: [],
      invalid: ["PR #2 (HTTP 502)", "PR #1 posts/2030/2030-01-01-bad-one.json"],
      now: NOW,
      params: params(),
    });
    expect(view.invalid).toEqual(["PR #1 posts/2030/2030-01-01-bad-one.json", "PR #2 (HTTP 502)"]);
    expect(view.rows).toEqual([]);
    expect(view.emptyText).toBe("No upcoming posts.");
  });
});

describe("RDS-50..54 editing", () => {
  const view = (
    post: PostEntry,
    o: { prs?: RecordPr[]; editing?: boolean; now?: Date; main?: PostEntry[] } = {},
  ) =>
    buildPostsTab({
      main: o.main ?? [LIVE, MERGED],
      prs: o.prs ?? [prOf(OPEN), prOf(HELD, { held: true, number: 12 })],
      invalid: [],
      now: o.now ?? NOW,
      params: params({ post: post.stem }),
      ...(o.editing === undefined ? { editing: true } : { editing: o.editing }),
    });

  it("RDS-50 an open, unheld PR before the auto-merge time is editable, with the loaded SHAs", () => {
    const v = view(OPEN).selected;
    expect(v?.editor).toMatchObject({
      stem: OPEN.stem,
      pr: 11,
      headSha: "a".repeat(40),
      blobSha: "b".repeat(40),
      closeTime: "17:00",
      initialNetwork: "instagram",
    });
    expect(v?.editor?.networks.map((n) => [n.platform, n.on])).toEqual([
      ["instagram", true],
      ["tiktok", null],
      ["youtube", true],
    ]);
    const yt = v?.editor?.networks.find((n) => n.platform === "youtube");
    expect(yt).toMatchObject({ title: "Open PR title", captionLabel: "Description", limit: 5000 });
    expect(yt?.altText).toBeNull();
    expect(v?.hold).toEqual({ stem: OPEN.stem, pr: 11, headSha: "a".repeat(40) });
    expect(view(OPEN).intro).toBe("Edit a post until it merges, 2 hours before it goes out.");
  });

  it("RDS-50 from the auto-merge time the editor is read-only and says why; Stop stays", () => {
    // 2030-01-08 19:00 São Paulo (UTC−3) − 2 h = 20:00Z.
    const v = view(OPEN, { now: new Date("2030-01-08T20:00:00Z") }).selected;
    expect(v?.editor).toBeNull();
    expect(v?.readOnlyLine).toBe("Edits close at 17:00, 2 hours before the post.");
    expect(v?.hold?.pr).toBe(11);
    expect(view(OPEN, { now: new Date("2030-01-08T19:59:00Z") }).selected?.editor).not.toBeNull();
  });

  it("RDS-51 without the write token the page is read-only and says editing is not set up", () => {
    const v = view(OPEN, { editing: false });
    expect(v.selected?.editor).toBeNull();
    expect(v.selected?.hold).toBeNull();
    expect(v.selected?.readOnlyLine).toBe("Editing is not set up. This post is read-only.");
    expect(v.intro).toBe("Posts merge 2 hours before they go out. Editing is not set up.");
    expect(view(MERGED, { editing: false }).selected?.hold).toBeNull();
  });

  it("RDS-54 a held PR has no editor and no Stop; the step says Stopped (hold)", () => {
    const v = view(HELD).selected;
    expect(v?.editor).toBeNull();
    expect(v?.hold).toBeNull();
    expect(v?.steps.map((s) => s.word)).toContain("Stopped (hold)");
  });

  it("RDS-54 a merged post can be stopped until every network is out; then not", () => {
    const merged = view(MERGED).selected;
    expect(merged?.editor).toBeNull();
    expect(merged?.hold).toEqual({ stem: MERGED.stem, pr: null, headSha: null });
    // LIVE is before today and has a published network: nothing to stop.
    expect(view(LIVE).selected?.hold).toBeNull();
    const out = entryOf("2030-01-07", "all-out-post", { instagram: platform("ready") }, {
      schema: 1,
      platforms: { instagram: published() },
    } as PostEntry["state"]);
    expect(allOut(out)).toBe(true);
    expect(view(out, { main: [out] }).selected?.hold).toBeNull();
    expect(allOut(MERGED)).toBe(false);
  });

  it("RDS-53 after an edit the earlier approval no longer counts: Marketing review, Needed again", () => {
    const v = view(OPEN, {
      prs: [prOf(OPEN, { approved: false, approvedEarlier: true })],
    }).selected;
    expect(v?.steps.find((s) => s.label === "Marketing review")).toMatchObject({
      word: "Needed again",
      tone: "warning",
    });
  });
});
