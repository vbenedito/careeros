/**
 * RDS-31 Overview of the admin: pure view model over the post entries (ADM-21 data). No I/O.
 * Today per network, a count per effective status, the next 7 days for the lane calendar, the
 * failures of the last 7 days, and the posted videos. "Today" is the São Paulo calendar day
 * (the records' time zone, PST-04).
 */
import { type EffectiveStatus, POST_TIMEZONE, type PostPlatform } from "@careeros/shared";
import { addDays } from "@/lib/ui/dates";
import { dayLabel, type Lane, type LaneEntry } from "@/lib/ui/lane-calendar";
import type { StatusTone } from "@/lib/ui/status-word";
import type { PostEntry } from "./posts";
import {
  buildPosts,
  PLATFORM_NAME,
  type PostPlatformCell,
  type PostRow,
  type PostsView,
  STATUS_WORD,
} from "./posts-view";

/** RDS-31: the three networks of the Today zone and the lane calendar, in this order. */
export const OVERVIEW_PLATFORMS: readonly PostPlatform[] = ["instagram", "youtube", "tiktok"];

/** RDS-31 (3): the calendar and the failure list look this many days ahead / back. */
export const OVERVIEW_DAYS = 7;

/** The six effective statuses of RDS-31 (2), in this order. */
export const COUNT_STATUSES: readonly EffectiveStatus[] = [
  "draft",
  "ready",
  "queued",
  "published",
  "failed",
  "skipped",
];

const rank = (p: PostPlatform): number => {
  const i = OVERVIEW_PLATFORMS.indexOf(p);
  return i === -1 ? OVERVIEW_PLATFORMS.length : i;
};

/** Today's calendar day in São Paulo, `YYYY-MM-DD`. */
export function todayInSaoPaulo(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: POST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export const TONE: Record<PostPlatformCell["status"], StatusTone> = {
  published: "success",
  failed: "danger",
  queued: "pending",
  ready: "pending",
  draft: "neutral",
  skipped: "neutral",
  unknown: "warning",
};

export interface TodayItem {
  key: string;
  title: string;
  platform: PostPlatform;
  name: string;
  time: string;
  tone: StatusTone;
  word: string;
  /** A second line under the word (the TikTok "make it public" step), or null. */
  note: string | null;
  /** The live post (ADM-21 link rules), or null. */
  url: string | null;
}

export interface CountView {
  status: EffectiveStatus;
  label: string;
  count: number;
}

export interface FailureRow {
  key: string;
  /** "Sat 12 Dec" */
  date: string;
  name: string;
  /** "Failed, HTTP 400" */
  text: string;
}

export interface OverviewView {
  today: { day: string; items: TodayItem[] };
  counts: CountView[];
  /** Network posts whose state file is unreadable: not in any count. */
  unknownCount: number;
  calendar: { startDay: string; lanes: Lane[]; entries: LaneEntry[] };
  failures: FailureRow[];
  posted: PostsView;
}

/** Which cell of a day wins when several posts share it (RDS-31 (3)): the most urgent. */
const URGENCY: Record<PostPlatformCell["status"], number> = {
  failed: 6,
  unknown: 5,
  queued: 4,
  ready: 3,
  draft: 2,
  published: 1,
  skipped: 0,
};

/** One entry per lane and day. See `mergeLaneEntries`. */
interface Slot {
  row: PostRow;
  cell: PostPlatformCell;
}

/**
 * `LaneCalendar` keeps only the LAST entry of a lane and day (it indexes entries in a Map). Two
 * posts on one day and network would hide each other by accident, so they are merged here: the
 * most urgent status is shown and the word says how many more there are ("Failed (+1 more)").
 */
export function mergeLaneEntries(slots: readonly (Slot & { day: string })[]): LaneEntry[] {
  const byCell = new Map<string, (Slot & { day: string })[]>();
  for (const s of slots) {
    const key = `${s.cell.platform}|${s.day}`;
    byCell.set(key, [...(byCell.get(key) ?? []), s]);
  }
  return [...byCell.values()].map((group) => {
    const best = [...group].sort(
      (a, b) =>
        URGENCY[b.cell.status] - URGENCY[a.cell.status] || a.row.date.localeCompare(b.row.date),
    )[0] as Slot & { day: string };
    const more = group.length - 1;
    const time = best.row.date.slice(11);
    return {
      laneId: best.cell.platform,
      day: best.day,
      time,
      tone: TONE[best.cell.status],
      word: `${best.cell.word}${more > 0 ? ` (+${more} more)` : ""}`,
    };
  });
}

function todayItem(row: PostRow, cell: PostPlatformCell, unmerged: boolean): TodayItem {
  const base = {
    key: `${row.stem}-${cell.platform}`,
    title: row.title,
    platform: cell.platform,
    name: cell.name,
    time: row.date.slice(11),
    url: cell.url,
  };
  // PST-16: TikTok publishes as a private video; CareerOS cannot see whether it is public yet.
  if (cell.platform === "tiktok" && cell.status === "published")
    return {
      ...base,
      tone: "warning",
      word: "Private, waiting for you",
      note: "Open TikTok to make it public",
    };
  // Before the merge the product owner can still stop the post.
  if (unmerged && cell.status !== "published" && cell.status !== "failed")
    return { ...base, tone: "pending", word: "Veto window open", note: null };
  return {
    ...base,
    tone: TONE[cell.status],
    word: cell.word + (cell.httpNote !== null ? ` (${cell.httpNote})` : ""),
    note: null,
  };
}

/**
 * @param unmergedStems stems of posts whose record is still in an open PR (veto window open).
 *   Empty until the open-PR read of #343 exists: every record read today is on `main`.
 */
export function buildOverview(
  posts: readonly PostEntry[],
  invalid: readonly string[],
  now: Date,
  unmergedStems: ReadonlySet<string> = new Set(),
): OverviewView {
  const day = todayInSaoPaulo(now);
  const view = buildPosts(posts, invalid);
  const lastDay = addDays(day, OVERVIEW_DAYS - 1);
  const firstFailureDay = addDays(day, -(OVERVIEW_DAYS - 1));

  const items: TodayItem[] = [];
  const slots: (Slot & { day: string })[] = [];
  const failures: (FailureRow & { sort: string })[] = [];
  const tally = new Map<EffectiveStatus, number>();
  let unknownCount = 0;

  // `view.rows` is newest first; Today lists the earliest post of the day first.
  for (const row of [...view.rows].reverse()) {
    const rowDay = row.date.slice(0, 10);
    // Networks in the RDS-31 order (Instagram, YouTube, TikTok), not the record's own order.
    const ordered = [...row.platforms].sort((a, b) => rank(a.platform) - rank(b.platform));
    for (const cell of ordered) {
      if (cell.status === "unknown") unknownCount += 1;
      else tally.set(cell.status, (tally.get(cell.status) ?? 0) + 1);
      if (!OVERVIEW_PLATFORMS.includes(cell.platform)) continue;
      if (rowDay === day) items.push(todayItem(row, cell, unmergedStems.has(row.stem)));
      if (rowDay >= day && rowDay <= lastDay) slots.push({ row, cell, day: rowDay });
      if (cell.status === "failed" && rowDay >= firstFailureDay && rowDay <= day)
        failures.push({
          key: `${row.stem}-${cell.platform}`,
          date: dayLabel(rowDay),
          name: cell.name,
          text: `Failed${cell.httpNote !== null ? `, ${cell.httpNote}` : ""}`,
          sort: row.date,
        });
    }
  }

  const postedRows = view.rows.filter((r) => r.platforms.some((c) => c.status === "published"));
  const published = postedRows.flatMap((r) => r.platforms).filter((c) => c.status === "published");
  const posted: PostsView = {
    headline:
      postedRows.length === 0
        ? "No video is published yet."
        : `${postedRows.length} ${postedRows.length === 1 ? "video" : "videos"}: ${published.length} network ${published.length === 1 ? "post is" : "posts are"} published`,
    rows: postedRows,
    invalid: view.invalid,
  };

  return {
    today: { day, items },
    counts: COUNT_STATUSES.map((status) => ({
      status,
      label: STATUS_WORD[status],
      count: tally.get(status) ?? 0,
    })),
    unknownCount,
    calendar: {
      startDay: day,
      lanes: OVERVIEW_PLATFORMS.map((p) => ({ id: p, label: PLATFORM_NAME[p] })),
      entries: mergeLaneEntries(slots),
    },
    failures: failures
      .sort((a, b) => b.sort.localeCompare(a.sort))
      .map(({ sort: _sort, ...row }) => row),
    posted,
  };
}
