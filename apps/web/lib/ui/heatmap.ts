import { formatDuration } from "@careeros/shared";
import { addDays, isValidDay, mondayIndex, monthDay, weekdayShort } from "./dates";

/** RDS-24, RDS-05 heatmap. 12 weeks = 84 days, today last. */
export const HEATMAP_WEEKS = 12;
export const HEATMAP_DAYS = HEATMAP_WEEKS * 7;

/** Five steps: 0 is the empty step, 4 the darkest. */
export type HeatLevel = 0 | 1 | 2 | 3 | 4;

export interface HeatmapDay {
  /** `YYYY-MM-DD` in the viewer's time zone. */
  day: string;
  seconds: number;
}

export interface HeatmapCell {
  day: string;
  seconds: number;
  level: HeatLevel;
  /** Accessible name: "Tue, Dec 1: 1h 12m". */
  label: string;
}

export interface HeatmapView {
  /** Columns are weeks starting on Monday; a null is a day outside the 84 (before the first, after today). */
  weeks: (HeatmapCell | null)[][];
  caption: string;
  legend: { less: string; more: string };
  /** The numbers in words, for the "Details" text equivalent (RDS-07). */
  summary: string;
  /** Days with study time, for the "Details" table. */
  details: HeatmapCell[];
}

/**
 * Tailwind classes of the five steps (RDS-24): `--primary` at 35, 55, 75 and 100 % over the card,
 * `--muted` for no study time. The alphas are checked against the tokens in both themes by
 * `packages/shared/src/theme-contrast.test.ts` (step 1 stays visible next to the empty step).
 */
export const HEAT_CLASS: Record<HeatLevel, string> = {
  0: "bg-muted ring-1 ring-inset ring-border",
  1: "bg-primary/35",
  2: "bg-primary/55",
  3: "bg-primary/75",
  4: "bg-primary",
};

export function heatLevel(seconds: number, maxSeconds: number): HeatLevel {
  if (!(seconds > 0) || !(maxSeconds > 0)) return 0;
  const step = Math.ceil((seconds / maxSeconds) * 4);
  return Math.min(4, Math.max(1, step)) as HeatLevel;
}

export function heatmapLabel(day: string, seconds: number): string {
  const time = seconds >= 60 ? formatDuration(seconds) : seconds > 0 ? "<1m" : "no study time";
  return `${weekdayShort(day)}, ${monthDay(day)}: ${time}`;
}

/**
 * `today` is the last day and must be a real `YYYY-MM-DD` date (throws a `RangeError` otherwise).
 * Days missing from `totals` count as no time; entries with a bad day string or a non-finite
 * number are ignored, and several entries for one day are added up.
 */
export function buildHeatmap(today: string, totals: readonly HeatmapDay[]): HeatmapView {
  addDays(today, 0); // validates `today`
  const byDay = new Map<string, number>();
  for (const { day, seconds } of totals) {
    if (!isValidDay(day) || !Number.isFinite(seconds)) continue;
    byDay.set(day, (byDay.get(day) ?? 0) + seconds);
  }
  const start = addDays(today, -(HEATMAP_DAYS - 1));
  const days = Array.from({ length: HEATMAP_DAYS }, (_, i) => addDays(start, i));
  const max = Math.max(0, ...days.map((d) => byDay.get(d) ?? 0));

  const cells: HeatmapCell[] = days.map((day) => {
    const seconds = Math.max(0, byDay.get(day) ?? 0);
    return { day, seconds, level: heatLevel(seconds, max), label: heatmapLabel(day, seconds) };
  });

  const lead = mondayIndex(start);
  const padded: (HeatmapCell | null)[] = [...Array<null>(lead).fill(null), ...cells];
  while (padded.length % 7 !== 0) padded.push(null);
  const weeks: (HeatmapCell | null)[][] = [];
  for (let i = 0; i < padded.length; i += 7) weeks.push(padded.slice(i, i + 7));

  const details = cells.filter((c) => c.seconds > 0);
  const total = cells.reduce((sum, c) => sum + c.seconds, 0);
  const summary =
    details.length === 0
      ? `No study time in the last ${HEATMAP_WEEKS} weeks.`
      : `${details.length} of the last ${HEATMAP_DAYS} days have study time, ${formatDuration(total)} in total.`;

  return {
    weeks,
    caption: "Each square is one day. Darker means more study time.",
    legend: { less: "Less", more: "More" },
    summary,
    details,
  };
}
