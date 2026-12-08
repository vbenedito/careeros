import type { PostRecord, PostState } from "@careeros/shared";
import { describe, expect, it } from "vitest";
import { buildOverview, mergeLaneEntries, todayInSaoPaulo } from "./overview-view";
import type { PostEntry } from "./posts";

const entry = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  caption: "c",
  hashtags: [],
  link: null,
  alt_text: null,
  text_version: "t",
  ...extra,
});

function post(
  date: string,
  slug: string,
  platforms: Record<string, string>,
  state: Record<string, Record<string, unknown>> | null = null,
  time = "19:00",
): PostEntry {
  const record = {
    schema: 1,
    slug,
    date,
    time,
    timezone: "America/Sao_Paulo",
    pillar: "p",
    format: "f",
    video: { release: "r", asset: "a.mp4", sha256: "b".repeat(64) },
    music_license: "original:careeros_music:1",
    ai_label: false,
    platforms: Object.fromEntries(
      Object.entries(platforms).map(([p, s]) => [
        p,
        p === "youtube" ? entry(s, { title: `Title ${slug}` }) : entry(s),
      ]),
    ),
  } as unknown as PostRecord;
  const full = state
    ? ({
        schema: 1,
        platforms: Object.fromEntries(
          Object.entries(state).map(([p, s]) => [
            p,
            {
              attempts: 1,
              platform_id: "id",
              url: null,
              published_at: null,
              issue: null,
              error: null,
              metrics: null,
              ...s,
            },
          ]),
        ),
      } as unknown as PostState)
    : null;
  return { stem: `${date}-${slug}`, record, state: full, stateInvalid: false };
}

// 2026-12-11 12:00 São Paulo = 15:00 UTC.
const NOW = new Date("2026-12-11T15:00:00Z");

describe("overview view (RDS-31)", () => {
  it("RDS-31 today is the São Paulo day, not the UTC day", () => {
    expect(todayInSaoPaulo(new Date("2026-12-12T01:30:00Z"))).toBe("2026-12-11");
    expect(todayInSaoPaulo(new Date("2026-12-12T03:30:00Z"))).toBe("2026-12-12");
  });

  it("RDS-31 Today: one item per network in the order Instagram, YouTube, TikTok, with time and word", () => {
    const view = buildOverview(
      [
        post("2026-12-11", "a", {
          tiktok: "ready",
          youtube: "ready",
          instagram: "ready",
          linkedin: "ready",
        }),
        post("2026-12-10", "yesterday", { instagram: "ready" }),
      ],
      [],
      NOW,
    );
    expect(view.today.items.map((i) => [i.name, i.time, i.word])).toEqual([
      ["Instagram", "19:00", "Scheduled"],
      ["YouTube", "19:00", "Scheduled"],
      ["TikTok", "19:00", "Scheduled"],
    ]);
  });

  it("RDS-31 no post today: no items", () => {
    expect(
      buildOverview([post("2026-12-12", "a", { instagram: "ready" })], [], NOW).today.items,
    ).toEqual([]);
  });

  it("RDS-31 ADM-21 a published network carries its https link; a non-https one gets none", () => {
    const view = buildOverview(
      [
        post(
          "2026-12-11",
          "a",
          { instagram: "ready", youtube: "ready" },
          {
            instagram: { status: "published", url: "https://example.test/p" },
            youtube: { status: "published", url: "javascript:alert(1)" },
          },
        ),
      ],
      [],
      NOW,
    );
    const [ig, yt] = view.today.items;
    expect(ig?.url).toBe("https://example.test/p");
    expect(ig?.word).toBe("Published");
    expect(yt?.url).toBeNull();
  });

  it("RDS-31 PST-16 a published TikTok post is private and waits for the owner", () => {
    const view = buildOverview(
      [post("2026-12-11", "a", { tiktok: "ready" }, { tiktok: { status: "published" } })],
      [],
      NOW,
    );
    expect(view.today.items[0]).toMatchObject({
      word: "Private, waiting for you",
      note: "Open TikTok to make it public",
      url: null,
    });
  });

  it("RDS-31 before the merge the word is 'Veto window open'; a failed or published network keeps its own word", () => {
    const p = post(
      "2026-12-11",
      "a",
      { instagram: "ready", youtube: "ready", tiktok: "ready" },
      { youtube: { status: "failed", error: { http_status: 400, code: "x" } } },
    );
    const view = buildOverview([p], [], NOW, new Set([p.stem]));
    expect(view.today.items.map((i) => i.word)).toEqual([
      "Veto window open",
      "Failed (HTTP 400)",
      "Veto window open",
    ]);
  });

  it("RDS-31 Pipeline: a count per effective status over all posts, unknown ones apart", () => {
    const bad = { ...post("2026-12-20", "b", { instagram: "ready" }), stateInvalid: true };
    const view = buildOverview(
      [
        post(
          "2026-12-01",
          "a",
          { instagram: "ready", youtube: "ready", tiktok: "draft" },
          {
            instagram: { status: "published" },
            youtube: { status: "failed" },
          },
        ),
        post(
          "2026-12-02",
          "c",
          { instagram: "skipped", linkedin: "ready" },
          { instagram: { status: "skipped" } },
        ),
        bad,
      ],
      [],
      NOW,
    );
    expect(view.counts.map((c) => [c.label, c.count])).toEqual([
      ["Draft", 1],
      ["Scheduled", 1],
      ["Queued", 0],
      ["Published", 1],
      ["Failed", 1],
      ["Skipped", 1],
    ]);
    expect(view.unknownCount).toBe(1);
  });

  it("RDS-31 Next 7 days: today and six more, three lanes; later and earlier days are left out", () => {
    const view = buildOverview(
      [
        post("2026-12-11", "a", { instagram: "ready" }),
        post("2026-12-17", "b", { youtube: "ready" }),
        post("2026-12-18", "far", { youtube: "ready" }),
        post("2026-12-10", "past", { youtube: "ready" }),
      ],
      [],
      NOW,
    );
    expect(view.calendar.startDay).toBe("2026-12-11");
    expect(view.calendar.lanes.map((l) => l.label)).toEqual(["Instagram", "YouTube", "TikTok"]);
    expect(view.calendar.entries.map((e) => [e.laneId, e.day])).toEqual([
      ["instagram", "2026-12-11"],
      ["youtube", "2026-12-17"],
    ]);
  });

  it("RDS-31 two posts on one network and day are merged, the most urgent status shows (the lane calendar keeps the last entry only)", () => {
    const entries = buildOverview(
      [
        post(
          "2026-12-12",
          "early",
          { instagram: "ready" },
          { instagram: { status: "failed" } },
          "08:00",
        ),
        post("2026-12-12", "late", { instagram: "ready" }, null, "20:00"),
      ],
      [],
      NOW,
    ).calendar.entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ tone: "danger", word: "Failed (+1 more)", time: "08:00" });
    expect(mergeLaneEntries([])).toEqual([]);
  });

  it("RDS-31 PST-20 Failures: the last 7 days, newest first, 'Failed, HTTP n' and no other detail", () => {
    const view = buildOverview(
      [
        post(
          "2026-12-05",
          "a",
          { instagram: "ready" },
          { instagram: { status: "failed", error: { http_status: 400, code: "secret-code" } } },
        ),
        post(
          "2026-12-09",
          "b",
          { youtube: "ready" },
          { youtube: { status: "failed", error: null } },
        ),
        post("2026-12-04", "old", { instagram: "ready" }, { instagram: { status: "failed" } }),
        post("2026-12-12", "future", { instagram: "ready" }, { instagram: { status: "failed" } }),
      ],
      [],
      NOW,
    );
    expect(view.failures.map((f) => [f.date, f.name, f.text])).toEqual([
      ["Wed 9 Dec", "YouTube", "Failed"],
      ["Sat 5 Dec", "Instagram", "Failed, HTTP 400"],
    ]);
    expect(JSON.stringify(view.failures)).not.toContain("secret-code");
  });

  it("ADM-21 RDS-31 Posted videos: only posts with a published network, newest first; invalid files kept", () => {
    const view = buildOverview(
      [
        post("2026-12-01", "a", { instagram: "ready" }, { instagram: { status: "published" } }),
        post("2026-12-08", "b", { instagram: "ready" }, { instagram: { status: "published" } }),
        post("2026-12-20", "c", { instagram: "ready" }),
      ],
      ["posts/2026/bad.json"],
      NOW,
    );
    expect(view.posted.rows.map((r) => r.stem)).toEqual(["2026-12-08-b", "2026-12-01-a"]);
    expect(view.posted.invalid).toEqual(["posts/2026/bad.json"]);
    expect(buildOverview([], [], NOW).posted.headline).toBe("No video is published yet.");
  });
});
