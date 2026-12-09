/**
 * RDS-40..43: view model of the admin Posts tab (read view). Pure: no I/O, no clock (`now` is
 * given). It joins the records on `main` (ADM-21) with the open record PRs (RDS-41) into one row
 * per stem (a record on `main` wins), filters and sorts the list (RDS-40), and builds the post view
 * with its pipeline steps (RDS-42) and the read-only line (RDS-43).
 */
import {
  AUTO_MERGE_LEAD_H,
  type EffectiveStatus,
  POST_PLATFORMS,
  type PostPlatform,
} from "@careeros/shared";
import type { StatusTone } from "@/lib/ui/status-word";
import { TONE, todayInSaoPaulo } from "./overview-view";
import type { PostEntry } from "./posts";
import {
  buildPosts,
  formatPublishedAt,
  PLATFORM_NAME,
  type PostPlatformCell,
  safeUrl,
} from "./posts-view";
import type { CheckState, RecordPr } from "./record-prs";

export const POSTS_PATH = "/admin/posts";

export const SHOW_FILTERS = ["upcoming", "published", "failed", "all"] as const;
export type ShowFilter = (typeof SHOW_FILTERS)[number];
const FILTER_LABEL: Record<ShowFilter, string> = {
  upcoming: "Upcoming",
  published: "Published",
  failed: "Failed",
  all: "All",
};
const EMPTY_TEXT: Record<ShowFilter, string> = {
  upcoming: "No upcoming posts.",
  published: "No published posts.",
  failed: "No failed posts.",
  all: "No posts yet.",
};

/** RDS-42: the character limit per network (PST rules); LinkedIn has none shown. */
export const CAPTION_LIMIT: Partial<Record<PostPlatform, number>> = {
  instagram: 2200,
  youtube: 5000,
  tiktok: 2200,
};

export const READ_ONLY_LINE = "This post is merged. Change it on GitHub.";

/** Query parameters of the page, checked against the allowed values. */
export interface TabParams {
  show: ShowFilter;
  post: string | null;
  net: PostPlatform | null;
}

type Raw = string | string[] | undefined;
const first = (v: Raw): string | undefined => (Array.isArray(v) ? v[0] : v);

export function parseTabParams(sp: Record<string, Raw>): TabParams {
  const show = first(sp.show);
  const post = first(sp.post);
  const net = first(sp.net);
  return {
    show: SHOW_FILTERS.find((s) => s === show) ?? "upcoming",
    post: post !== undefined && /^\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,60}$/.test(post) ? post : null,
    net: POST_PLATFORMS.find((p) => p === net) ?? null,
  };
}

export function postsHref(p: {
  show: ShowFilter;
  post?: string | null;
  net?: PostPlatform | null;
}) {
  const q = new URLSearchParams({ show: p.show });
  if (p.post) q.set("post", p.post);
  if (p.post && p.net) q.set("net", p.net);
  return `${POSTS_PATH}?${q.toString()}`;
}

/** Records on `main` and the records of open PRs, one entry per stem (RDS-40: `main` wins). */
export function mergeEntries(
  main: readonly PostEntry[],
  prs: readonly RecordPr[],
): { entries: PostEntry[]; unmergedStems: Set<string> } {
  const onMain = new Set(main.map((p) => p.stem));
  const unmergedStems = new Set<string>();
  const entries = [...main];
  for (const pr of prs) {
    if (onMain.has(pr.stem) || unmergedStems.has(pr.stem)) continue;
    unmergedStems.add(pr.stem);
    entries.push(pr.entry);
  }
  return { entries, unmergedStems };
}

export interface FilterLink {
  id: ShowFilter;
  label: string;
  href: string;
  current: boolean;
}

export interface ListRow {
  stem: string;
  when: string;
  title: string;
  href: string;
  current: boolean;
  cells: (PostPlatformCell & { tone: StatusTone })[];
}

export interface Step {
  label: string;
  /** A short second line, e.g. the time the PR was opened. */
  detail: string | null;
  word: string;
  tone: StatusTone;
}

export interface NetworkView {
  platform: PostPlatform;
  name: string;
  href: string;
  current: boolean;
  /** "On", "Off" or "Draft". */
  onWord: string;
  title: string | null;
  captionLabel: "Caption" | "Description";
  caption: string;
  /** "123 / 2200", or "123 characters" where the network has no limit shown. */
  count: string;
  overLimit: boolean;
  hashtags: string[];
  altText: string | null;
  link: string | null;
  /** The link as an anchor target: only a plain https address. */
  linkHref: string | null;
}

export interface PostDetail {
  stem: string;
  title: string;
  format: string;
  pillar: string;
  videoFile: string;
  musicLine: string;
  date: string;
  time: string;
  steps: Step[];
  networks: NetworkView[];
  /** `null` for a post whose record is on `main`. */
  prUrl: string | null;
  readOnlyLine: string | null;
  backHref: string;
}

export interface PostsTabView {
  filters: FilterLink[];
  rows: ListRow[];
  emptyText: string;
  invalid: string[];
  selected: PostDetail | null;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Wed 17:00": the post's São Paulo wall-clock time minus `AUTO_MERGE_LEAD_H` hours. */
export function autoMergeWhen(date: string, time: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  const t = new Date(Date.UTC(y, m - 1, d, hh, mm) - AUTO_MERGE_LEAD_H * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${DAYS[t.getUTCDay()]} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

const CHECK_STEP: Record<CheckState, { word: string; tone: StatusTone }> = {
  success: { word: "Passed", tone: "success" },
  pending: { word: "Pending", tone: "pending" },
  failure: { word: "Failed", tone: "danger" },
  error: { word: "Failed", tone: "danger" },
  missing: { word: "Missing", tone: "warning" },
};

function publishSteps(cells: readonly PostPlatformCell[]): Step[] {
  return cells.map((c) => ({
    label: `Published, ${c.name}`,
    detail: null,
    word: c.word + (c.httpNote !== null ? ` (${c.httpNote})` : ""),
    tone: TONE[c.status],
  }));
}

function stepsOf(
  entry: PostEntry,
  pr: RecordPr | null,
  cells: readonly PostPlatformCell[],
): Step[] {
  const when = autoMergeWhen(entry.record.date, entry.record.time);
  if (pr === null)
    return [
      { label: `Auto-merge, ${when}`, detail: null, word: "Merged", tone: "success" },
      ...publishSteps(cells),
    ];
  const check = CHECK_STEP[pr.check];
  return [
    {
      label: "PR opened",
      detail: formatPublishedAt(pr.openedAt),
      word: "Done",
      tone: "success",
    },
    { label: "Check", detail: null, ...check },
    {
      label: "Marketing review",
      detail: null,
      word: pr.approved ? "Approved" : "Waiting",
      tone: pr.approved ? "success" : "pending",
    },
    pr.held
      ? { label: `Auto-merge, ${when}`, detail: null, word: "Stopped (hold)", tone: "warning" }
      : { label: `Auto-merge, ${when}`, detail: null, word: "Waiting", tone: "pending" },
    ...publishSteps(cells),
  ];
}

function onWord(status: EffectiveStatus | "unknown" | null): string {
  if (status === "draft") return "Draft";
  if (status === "skipped") return "Off";
  return "On";
}

function networksOf(
  entry: PostEntry,
  cells: readonly PostPlatformCell[],
  params: TabParams,
): NetworkView[] {
  const present = POST_PLATFORMS.filter((p) => entry.record.platforms[p] !== undefined);
  const active = present.find((p) => p === params.net) ?? present[0];
  return present.map((platform) => {
    const rec = entry.record.platforms[platform];
    const caption = rec?.caption ?? "";
    const limit = CAPTION_LIMIT[platform];
    const cell = cells.find((c) => c.platform === platform);
    const title =
      platform === "youtube" ? ((entry.record.platforms.youtube?.title ?? "") as string) : null;
    const link = rec?.link ?? null;
    return {
      platform,
      name: PLATFORM_NAME[platform],
      href: postsHref({ show: params.show, post: entry.stem, net: platform }),
      current: platform === active,
      onWord: onWord(cell?.status ?? rec?.status ?? null),
      title,
      captionLabel: platform === "youtube" ? "Description" : "Caption",
      caption,
      count: limit === undefined ? `${caption.length} characters` : `${caption.length} / ${limit}`,
      overLimit: limit !== undefined && caption.length > limit,
      hashtags: rec?.hashtags ?? [],
      altText: platform === "instagram" ? (rec?.alt_text ?? null) : null,
      link,
      linkHref: safeUrl(link),
    };
  });
}

function detailOf(
  entry: PostEntry,
  pr: RecordPr | null,
  cells: readonly PostPlatformCell[],
  title: string,
  params: TabParams,
): PostDetail {
  const r = entry.record;
  const original = r.music_license.startsWith("original:");
  const published = cells.some((c) => c.status === "published");
  const prUrl = pr !== null && pr.url.startsWith("https://github.com/") ? pr.url : null;
  return {
    stem: entry.stem,
    title,
    format: r.format,
    pillar: r.pillar,
    videoFile: r.video.asset,
    musicLine: `Music: ${original ? "original" : r.music_license}. AI label: ${r.ai_label ? "yes" : "no"}.`,
    date: r.date,
    time: r.time,
    steps: stepsOf(entry, pr, cells),
    networks: networksOf(entry, cells, params),
    prUrl,
    readOnlyLine: pr === null || published ? READ_ONLY_LINE : null,
    backHref: postsHref({ show: params.show }),
  };
}

export function buildPostsTab(input: {
  main: readonly PostEntry[];
  prs: readonly RecordPr[];
  invalid: readonly string[];
  now: Date;
  params: TabParams;
}): PostsTabView {
  const { params } = input;
  const today = todayInSaoPaulo(input.now);
  const { entries, unmergedStems } = mergeEntries(input.main, input.prs);
  // Same PR as `mergeEntries` keeps: the first one for a stem (the newest, RDS-41 order).
  const prByStem = new Map<string, RecordPr>();
  for (const p of input.prs) if (!prByStem.has(p.stem)) prByStem.set(p.stem, p);
  const entryByStem = new Map(entries.map((e) => [e.stem, e]));
  const base = buildPosts(entries);

  const keep = (row: (typeof base.rows)[number]): boolean => {
    const cells = row.platforms;
    if (params.show === "all") return true;
    if (params.show === "published") return cells.some((c) => c.status === "published");
    if (params.show === "failed") return cells.some((c) => c.status === "failed");
    const allPublished = cells.length > 0 && cells.every((c) => c.status === "published");
    return row.date.slice(0, 10) >= today && !allPublished;
  };
  const filtered = base.rows.filter(keep);
  // `base.rows` is newest first; Upcoming reads from the soonest post.
  if (params.show === "upcoming") filtered.reverse();

  const rows: ListRow[] = filtered.map((row) => ({
    stem: row.stem,
    when: row.when,
    title: row.title,
    href: postsHref({ show: params.show, post: row.stem }),
    current: row.stem === params.post,
    cells: row.platforms.map((c) => ({ ...c, tone: TONE[c.status] })),
  }));

  const chosen = params.post === null ? undefined : entryByStem.get(params.post);
  const chosenRow = chosen && base.rows.find((r) => r.stem === chosen.stem);
  const selected =
    chosen && chosenRow
      ? detailOf(
          chosen,
          unmergedStems.has(chosen.stem) ? (prByStem.get(chosen.stem) ?? null) : null,
          chosenRow.platforms,
          chosenRow.title,
          params,
        )
      : null;

  return {
    filters: SHOW_FILTERS.map((id) => ({
      id,
      label: FILTER_LABEL[id],
      href: postsHref({ show: id }),
      current: id === params.show,
    })),
    rows,
    emptyText: EMPTY_TEXT[params.show],
    invalid: [...input.invalid].sort(),
    selected,
  };
}
