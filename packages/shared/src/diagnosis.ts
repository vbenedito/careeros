/**
 * Diagnosis rules (specs/v2/01-diagnosis.md §4.3, DGN-20..27 and DGN-49..54). One pure function: no clock, no
 * I/O, no AI, no UI texts. The inputs are the rows of DATA-19, DATA-20, DATA-21 and DATA-25,
 * read from our own database; they are not validated again here.
 */
import { DIAGNOSIS, PROBLEMS } from "./constants";
import { DIAGNOSIS_TOPICS, type TopicGroup } from "./topics";
import type { WeeklySummaryInput } from "./weekly-summary";

export type DiagnosisStatus = WeeklySummaryInput["topics"][number]["status"];

/**
 * DGN-23, DGN-50: here the catalog links a tracked problem to its topics. It may be empty. The
 * import needs it too (DGN-10): with an empty catalog it stores no date.
 */
export interface DiagnosisCatalog {
  problems: readonly { slug: string; topicSlugs: readonly string[] }[];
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
  /** DGN-49: solved problems per core topic, already validated (10 to 100). */
  goal: number;
}

export interface DiagnosisTopic {
  slug: string;
  name: string;
  group: TopicGroup;
  /** DGN-49 */
  target: number;
  solved: number | "unknown";
  /** DGN-50: never part of `solved` or of the status. "unknown" with an empty catalog. */
  practised: number | "unknown";
  status: DiagnosisStatus;
  daysSince: number | "unknown";
  stale: boolean;
}

/** DGN-51..54: plain numbers; the page writes the texts. */
export interface DiagnosisMetrics {
  /** DGN-51 */
  coverage: { gaps: number; total: number } | "unknown";
  /** DGN-52: topics with `solved >= target`. */
  depth: { reached: number; total: number } | "unknown";
  /** DGN-53: a number from 0 to 1; the good limit is `DGN_MEDIUM_HARD_MIN_SHARE`. */
  difficulty: { mediumOrHardShare: number | "unknown" };
  /** DGN-54: topics practised within `DGN_STALE_DAYS`; "unknown" when no topic has a date. */
  recency: { recent: number; total: number } | "unknown";
}

export interface Diagnosis {
  topics: DiagnosisTopic[];
  solvedByDifficulty: DifficultyCounts | null;
  importedAt: string | null;
  metrics: DiagnosisMetrics;
}

/** DGN-49. `Math.round` rounds a half up. */
export function topicTarget(goal: number, group: TopicGroup): number {
  if (group === "core") return goal;
  const share =
    group === "important" ? DIAGNOSIS.DGN_IMPORTANT_GOAL_SHARE : DIAGNOSIS.DGN_SMALLER_GOAL_SHARE;
  return Math.round(goal * share);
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
 * DGN-23 (b), DGN-50: per topic, the last tracked day and the slugs worked on. A row of LeetCode or
 * NeetCode counts when the catalog has its slug; the same slug on both is one problem. Other rows
 * are ignored (DGN-18).
 */
function trackedTopics(
  problems: DiagnosisCatalog["problems"],
  tracked: DiagnosisInput["tracked"],
): { days: Map<string, string>; practised: Map<string, Set<string>> } {
  const domains: readonly string[] = PROBLEMS.PROBLEM_DOMAINS;
  const bySlug = new Map(problems.map((p) => [p.slug, p]));
  const days = new Map<string, string>();
  const practised = new Map<string, Set<string>>();
  for (const { domain, problemSlug, lastDay } of tracked) {
    if (!domains.includes(domain)) continue;
    for (const topic of bySlug.get(problemSlug)?.topicSlugs ?? []) {
      keepLatest(days, topic, lastDay);
      const slugs = practised.get(topic) ?? new Set<string>();
      practised.set(topic, slugs.add(problemSlug));
    }
  }
  return { days, practised };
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

function difficultyShare(solved: DifficultyCounts | undefined): number | "unknown" {
  if (!solved) return "unknown";
  const total = solved.easy + solved.medium + solved.hard;
  return total === 0 ? "unknown" : (solved.medium + solved.hard) / total;
}

/** DGN-51..54. What cannot be known is "unknown", never 0. */
function metricsOf(
  topics: readonly DiagnosisTopic[],
  profile: DiagnosisImport | null,
): DiagnosisMetrics {
  const count = (test: (topic: DiagnosisTopic) => boolean) => topics.filter(test).length;
  const total = topics.length;
  return {
    coverage: profile ? { gaps: count((t) => t.status === "gap"), total } : "unknown",
    depth: profile
      ? { reached: count((t) => t.solved !== "unknown" && t.solved >= t.target), total }
      : "unknown",
    difficulty: { mediumOrHardShare: difficultyShare(profile?.solved) },
    recency: topics.some((t) => t.daysSince !== "unknown")
      ? { recent: count((t) => t.daysSince !== "unknown" && !t.stale), total }
      : "unknown",
  };
}

export function diagnose(input: DiagnosisInput): Diagnosis {
  const { catalog, goal, import: profile } = input;
  const importedTopics = new Map(profile?.topics.map((topic) => [topic.slug, topic]));
  const toDay = dayIn(input.timeZone);
  const today = toDay(input.now);
  const { days: lastDays, practised } = trackedTopics(catalog.problems, input.tracked);

  const topics = DIAGNOSIS_TOPICS.map(({ slug, name, group }): DiagnosisTopic => {
    const target = topicTarget(goal, group);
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
    return {
      slug,
      name,
      group,
      target,
      solved,
      // DGN-50: with no catalog there is nothing to match, so the count cannot be known.
      practised: catalog.problems.length === 0 ? "unknown" : (practised.get(slug)?.size ?? 0),
      status,
      daysSince,
      stale,
    };
  });

  return {
    topics: topics.sort(compareTopics),
    solvedByDifficulty: profile ? pickCounts(profile.solved) : null,
    importedAt: profile?.importedAt ?? null,
    metrics: metricsOf(topics, profile),
  };
}

/** `WeeklySummaryInputSchema` takes at most this many topics. */
const SUMMARY_TOPICS_MAX = 100;

/**
 * DGN-32: what the weekly paragraph gets: exactly these fields, no slug and no import time.
 * The target, group, practised count and metrics are not sent.
 * `null` when there is no topic to send: there is nothing to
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
