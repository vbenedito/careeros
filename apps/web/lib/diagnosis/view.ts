/**
 * View-model of the Diagnosis page (DASH-19, DGN-21..27, DGN-46, DGN-48, DGN-51..55). It only words
 * what the rules of `packages/shared` computed; no rule is computed here.
 */
import { DIAGNOSIS, type Diagnosis, type DiagnosisTopic, LEETCODE } from "@careeros/shared";
import type { StatusTone } from "@/lib/ui/status-word";
import { formatDate } from "./time";

export const NOT_ENOUGH_DATA = "Not enough data";
export const SETTINGS_LEETCODE_HREF = "/settings#leetcode";
export const SETTINGS_GOAL_HREF = "/settings#diagnosis-goal";
export const SETTINGS_PROBLEMS_HREF = "/settings#problems";

export interface SetupView {
  title: string;
  lines: string[];
  linkLabel: string;
  href: string;
}

export interface ProfileView {
  cells: { id: string; label: string; value: number }[];
  note: string;
}

export interface MetricView {
  id: "coverage" | "depth" | "difficulty" | "recency";
  name: string;
  value: string;
  meaning: string;
}

export interface TopicRowView {
  slug: string;
  name: string;
  /** `text` is null with no import: the page shows a dash with `label` for screen readers. */
  solved: { text: string | null; label: string };
  /** `text` is null with an empty catalog: a dash with `label`, like `solved`. */
  practiced: { text: string | null; label: string };
  /** `tone` is null for "Not enough data": a dashed outline and no colour (DGN-48). */
  status: { word: string; tone: StatusTone | null };
  last: string;
  staleNote: string | null;
}

export interface NoteView {
  id: "sources" | "dates" | "tracking";
  text: string;
  link?: { href: string; label: string };
}

export interface DiagnosisView {
  setup: SetupView | null;
  profile: ProfileView | null;
  metrics: MetricView[];
  goalText: string;
  topics: TopicRowView[];
  notes: NoteView[];
}

export interface DiagnosisViewInput {
  diagnosis: Diagnosis;
  goal: number;
  hasUsername: boolean;
  /** DGN-12 */
  importEnabled: boolean;
  timeZone: string;
  /** EXTENSION_FEATURES.problemTrackingNeetCode is live (ENV-05c). */
  neetCode: boolean;
  /** The label of the problem tracking switch when it is released and off (DGN-27), else null. */
  trackingOffLabel: string | null;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);
/**
 * Whole percent, rounded down. The margin repairs float error (0.29 * 100 is 28.999…) and is far
 * smaller than the distance from any real share to the next whole percent.
 */
export const percent = (share: number) => Math.floor(share * 100 + 1e-9);

const IMPORT_OFF = "Importing from LeetCode is turned off for now.";

function setupOf({ hasUsername, importEnabled, diagnosis }: DiagnosisViewInput): SetupView | null {
  if (diagnosis.importedAt !== null) return null;
  const off = importEnabled ? [] : [IMPORT_OFF];
  if (!hasUsername) {
    return {
      title: "Add your LeetCode username",
      lines: [
        "CareerOS compares the solved counts of your public LeetCode profile with your goal. No password.",
        ...off,
      ],
      linkLabel: "Add your username in Settings",
      href: SETTINGS_LEETCODE_HREF,
    };
  }
  return {
    title: "No LeetCode numbers yet",
    lines: [
      importEnabled
        ? "Your username is saved, but nothing was imported yet. Import your profile in Settings."
        : "Your username is saved, but nothing was imported yet.",
      ...off,
    ],
    linkLabel: "Open LeetCode settings",
    href: SETTINGS_LEETCODE_HREF,
  };
}

function profileOf({ diagnosis, timeZone }: DiagnosisViewInput): ProfileView | null {
  const { solvedByDifficulty: solved, importedAt } = diagnosis;
  if (!solved || importedAt === null) return null;
  return {
    cells: [
      { id: "all", label: "All", value: solved.all },
      { id: "easy", label: "Easy", value: solved.easy },
      { id: "medium", label: "Medium", value: solved.medium },
      { id: "hard", label: "Hard", value: solved.hard },
    ],
    note: `Problems solved on LeetCode. Profile imported ${formatDate(importedAt, timeZone)}.`,
  };
}

function metricsOf({ diagnosis }: DiagnosisViewInput): MetricView[] {
  const { coverage, depth, difficulty, recency } = diagnosis.metrics;
  const share = difficulty.mediumOrHardShare;
  return [
    {
      id: "coverage",
      name: "Coverage",
      value:
        coverage === "unknown"
          ? NOT_ENOUGH_DATA
          : `${coverage.gaps} of ${coverage.total} topics ${plural(coverage.gaps, "is a gap", "are gaps")}`,
      meaning: `A gap is a topic where you solved less than ${percent(DIAGNOSIS.DGN_GAP_MAX_SHARE)}% of its target.`,
    },
    {
      id: "depth",
      name: "Depth",
      value:
        depth === "unknown"
          ? NOT_ENOUGH_DATA
          : `${depth.reached} of ${depth.total} topics reached ${plural(depth.reached, "its", "their")} target`,
      meaning: "Topics where you solved at least as many problems as the target.",
    },
    {
      id: "difficulty",
      name: "Difficulty",
      value: share === "unknown" ? NOT_ENOUGH_DATA : `${percent(share)}% Medium or Hard`,
      meaning: `The share of your solved problems that are Medium or Hard. CareerOS's guide: ${percent(DIAGNOSIS.DGN_MEDIUM_HARD_MIN_SHARE)}% or more.`,
    },
    {
      id: "recency",
      name: "Recency",
      value:
        recency === "unknown"
          ? NOT_ENOUGH_DATA
          : `${recency.recent} of ${recency.total} topics practiced in the last ${DIAGNOSIS.DGN_STALE_DAYS} days`,
      meaning: "Counts only the dates CareerOS knows. The real number can be higher.",
    },
  ];
}

const STATUS: Record<DiagnosisTopic["status"], TopicRowView["status"]> = {
  strength: { word: "Strength", tone: "success" },
  steady: { word: "Steady", tone: "neutral" },
  gap: { word: "Gap", tone: "warning" },
  not_enough_data: { word: NOT_ENOUGH_DATA, tone: null },
};

function solvedOf({ solved, target }: DiagnosisTopic): TopicRowView["solved"] {
  if (solved === "unknown") return { text: null, label: "Not imported yet" };
  const text =
    solved > target ? `${solved} solved, target ${target}` : `${solved} of ${target} solved`;
  return { text, label: text };
}

function lastOf(days: number | "unknown"): string {
  if (days === "unknown") return NOT_ENOUGH_DATA;
  if (days === 0) return "Today";
  return `${days} ${plural(days, "day", "days")} ago`;
}

export function topicRow(topic: DiagnosisTopic): TopicRowView {
  return {
    slug: topic.slug,
    name: topic.name,
    solved: solvedOf(topic),
    practiced:
      topic.practised === "unknown"
        ? { text: null, label: "Not available yet" }
        : { text: String(topic.practised), label: String(topic.practised) },
    status: STATUS[topic.status],
    last: lastOf(topic.daysSince),
    staleNote: topic.stale ? "Not practiced for a while" : null,
  };
}

function notesOf({ diagnosis, trackingOffLabel, neetCode }: DiagnosisViewInput): NoteView[] {
  // DGN-50: the rules answer "unknown" only when the catalog is empty, and then no date exists.
  const noCatalog = diagnosis.topics.every((t) => t.practised === "unknown");
  const notes: NoteView[] = [
    {
      id: "sources",
      text: `Solved comes from your public LeetCode profile. Practiced counts the different ${neetCode ? "LeetCode and NeetCode" : "LeetCode"} problems that CareerOS tracked.`,
    },
  ];
  if (noCatalog) {
    notes.push({ id: "dates", text: "Practice dates and practiced counts aren't available yet." });
  } else if (diagnosis.topics.some((t) => t.daysSince === "unknown")) {
    notes.push({
      id: "dates",
      text: `Your public LeetCode profile shows only your last ${LEETCODE.LEETCODE_RECENT_AC_LIMIT} accepted problems.`,
    });
  }
  if (trackingOffLabel) {
    notes.push({
      id: "tracking",
      text: noCatalog
        ? "Problem tracking is off. When practiced counts are available, they will use the problems it tracks."
        : "The diagnosis sees more when problem tracking is on.",
      link: { href: SETTINGS_PROBLEMS_HREF, label: `Turn on ${trackingOffLabel}` },
    });
  }
  return notes;
}

export function buildDiagnosisView(input: DiagnosisViewInput): DiagnosisView {
  return {
    setup: setupOf(input),
    profile: profileOf(input),
    metrics: metricsOf(input),
    goalText: `Your goal is ${input.goal} solved problems per core topic.`,
    topics: input.diagnosis.topics.map(topicRow),
    notes: notesOf(input),
  };
}
