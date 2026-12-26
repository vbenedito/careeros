/**
 * Diagnosis rules (specs/v2/01-diagnosis.md §4.3, DGN-20..27). One pure function: no clock, no
 * I/O, no AI, no UI texts. The inputs are the rows of DATA-19, DATA-20, DATA-21 and DATA-25,
 * read from our own database; they are not validated again here.
 */
import type { CATALOG_DIFFICULTIES } from "./catalog";
import { DIAGNOSIS, PROBLEMS } from "./constants";
import type { WeeklySummaryInput } from "./weekly-summary";

export type DiagnosisStatus = WeeklySummaryInput["topics"][number]["status"];

export interface DiagnosisCatalog {
  topics: readonly { slug: string; name: string }[];
  problems: readonly {
    slug: string;
    difficulty: (typeof CATALOG_DIFFICULTIES)[number];
    topicSlugs: readonly string[];
    neetcode250: boolean;
    /** DGN-16: the NeetCode slug, only when it differs. */
    neetcodeSlug: string | null;
  }[];
}

export interface DifficultyCounts {
  easy: number;
  medium: number;
  hard: number;
  all: number;
}

export interface DiagnosisImport {
  solved: DifficultyCounts;
  importedAt: string;
  topics: readonly { slug: string; solved: number; lastAcceptedAt: string | null }[];
}

export interface DiagnosisInput {
  catalog: DiagnosisCatalog;
  import: DiagnosisImport | null;
  /** DATA-25: `lastDay` is already a local `YYYY-MM-DD`. */
  tracked: readonly { domain: string; problemSlug: string; lastDay: string }[];
  now: Date;
  /** IANA zone, already validated by the caller (DASH-07). */
  timeZone: string;
}

export interface DiagnosisTopic {
  slug: string;
  name: string;
  solved: number | "unknown";
  status: DiagnosisStatus;
  daysSince: number | "unknown";
  stale: boolean;
}

export interface Diagnosis {
  topics: DiagnosisTopic[];
  solvedByDifficulty: DifficultyCounts | null;
  importedAt: string | null;
}

/**
 * DGN-22. Callers compare this quotient with the limits directly: division is correctly rounded,
 * so 7/20 is the same number as 0.35 (multiplying `target` by a limit would not be exact).
 */
export function topicShare(solved: number, target: number): number {
  return Math.min(solved / target, 1);
}

function statusOf(solved: number, target: number): DiagnosisStatus {
  const share = topicShare(solved, target);
  if (share >= DIAGNOSIS.DGN_STRENGTH_MIN_SHARE) return "strength";
  return share < DIAGNOSIS.DGN_GAP_MAX_SHARE ? "gap" : "steady";
}

function pickCounts({ easy, medium, hard, all }: DifficultyCounts): DifficultyCounts {
  return { easy, medium, hard, all };
}

/** DGN-22: per tag, the number of NeetCode 250 problems that have it. */
function topicTargets(problems: DiagnosisCatalog["problems"]): Map<string, number> {
  const targets = new Map<string, number>();
  for (const problem of problems) {
    if (!problem.neetcode250) continue;
    for (const tag of new Set(problem.topicSlugs)) targets.set(tag, (targets.get(tag) ?? 0) + 1);
  }
  return targets;
}

/** The calendar day of `instant` in `timeZone`, as `YYYY-MM-DD`. */
function dayIn(timeZone: string): (instant: Date) => string {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (instant) => {
    const parts = new Map(format.formatToParts(instant).map((p) => [p.type, p.value]));
    return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")}`;
  };
}

/** Whole calendar days between two days (UTC has no DST); a later `day` counts as today. */
function daysBetween(day: string, today: string): number {
  return Math.max(0, (Date.parse(today) - Date.parse(day)) / 86_400_000);
}

function keepLatest(days: Map<string, string>, topic: string, day: string): void {
  const known = days.get(topic);
  if (known === undefined || day > known) days.set(topic, day);
}

/**
 * DGN-23 (b): per topic, the last tracked day. LeetCode rows match the catalog slug; NeetCode
 * rows match the linked NeetCode slug first (DGN-16). Other rows are ignored (DGN-18).
 */
function trackedDays(
  problems: DiagnosisCatalog["problems"],
  tracked: DiagnosisInput["tracked"],
): Map<string, string> {
  const [leetcode, neetcode] = PROBLEMS.PROBLEM_DOMAINS;
  const bySlug = new Map(problems.map((p) => [p.slug, p]));
  const byNeetcodeSlug = new Map(
    problems.flatMap((p) => (p.neetcodeSlug === null ? [] : [[p.neetcodeSlug, p] as const])),
  );
  const days = new Map<string, string>();
  for (const { domain, problemSlug, lastDay } of tracked) {
    let problem: DiagnosisCatalog["problems"][number] | undefined;
    if (domain === leetcode) problem = bySlug.get(problemSlug);
    else if (domain === neetcode) {
      problem = byNeetcodeSlug.get(problemSlug) ?? bySlug.get(problemSlug);
    }
    for (const topic of problem?.topicSlugs ?? []) keepLatest(days, topic, lastDay);
  }
  return days;
}

/** DGN-26. */
const STATUS_ORDER: Record<DiagnosisStatus, number> = {
  gap: 0,
  steady: 1,
  strength: 2,
  not_enough_data: 3,
};
/** A fixed locale, so the order never depends on the machine's. */
const byName = new Intl.Collator("en");

function compareTopics(a: DiagnosisTopic, b: DiagnosisTopic): number {
  return (
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
    byName.compare(a.name, b.name) ||
    (a.slug < b.slug ? -1 : 1)
  );
}

export function diagnose(input: DiagnosisInput): Diagnosis {
  const { catalog, import: profile } = input;
  const targets = topicTargets(catalog.problems);
  const importedTopics = new Map(profile?.topics.map((topic) => [topic.slug, topic]));
  const toDay = dayIn(input.timeZone);
  const today = toDay(input.now);
  const lastDays = trackedDays(catalog.problems, input.tracked);

  const topics: DiagnosisTopic[] = [];
  for (const { slug, name } of catalog.topics) {
    const target = targets.get(slug);
    if (target === undefined) continue;
    const importedTopic = importedTopics.get(slug);
    // DGN-23 (a): the imported instant becomes a day of the viewer's zone.
    if (importedTopic?.lastAcceptedAt) {
      keepLatest(lastDays, slug, toDay(new Date(importedTopic.lastAcceptedAt)));
    }
    const lastDay = lastDays.get(slug);
    const daysSince = lastDay === undefined ? "unknown" : daysBetween(lastDay, today);
    const stale = daysSince !== "unknown" && daysSince > DIAGNOSIS.DGN_STALE_DAYS;
    const solved = profile ? (importedTopic?.solved ?? 0) : "unknown";
    const status = solved === "unknown" ? "not_enough_data" : statusOf(solved, target);
    topics.push({ slug, name, solved, status, daysSince, stale });
  }

  return {
    topics: topics.sort(compareTopics),
    solvedByDifficulty: profile ? pickCounts(profile.solved) : null,
    importedAt: profile?.importedAt ?? null,
  };
}

/** `WeeklySummaryInputSchema` takes at most this many topics. */
const SUMMARY_TOPICS_MAX = 100;

/**
 * DGN-32: what the weekly paragraph gets: exactly these fields, no slug and no import time.
 * `null` when there is no topic to send (for example an empty catalog): there is nothing to
 * summarize and the caller must not call the provider. Whether a paragraph is due, including
 * "at least one topic with a status or a date", is the caller's check (DGN-30).
 */
export function weeklySummaryInput(diagnosis: Diagnosis): WeeklySummaryInput | null {
  if (diagnosis.topics.length === 0) return null;
  return {
    topics: diagnosis.topics
      .slice(0, SUMMARY_TOPICS_MAX)
      .map(({ name, solved, status, daysSince, stale }) => ({
        name,
        solved,
        status,
        daysSince,
        stale,
      })),
    solvedByDifficulty: diagnosis.solvedByDifficulty ?? "unknown",
  };
}
