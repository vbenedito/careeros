/**
 * Study activity bar chart data (DASH-08): one bar per day of the period, labelled by weekday
 * (week) or day number (month), today highlighted only when it is inside the period. Pure.
 */
import { formatDuration } from "@careeros/shared";
import type { DayTotal } from "./data";
import type { Period } from "./period";

export interface ActivityBar {
  day: string;
  /** Axis label: "Mon" … "Sun" (week) or "1" … "31" (month). */
  label: string;
  /** Minutes (the chart's y unit). */
  minutes: number;
  isToday: boolean;
  /** Tooltip: "Tue, Nov 3 · 1h 05m". */
  tooltip: string;
  /** The day's total, written above today's bar (RDS-22): "1h 12m". */
  total: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  return {
    weekday: WEEKDAYS[date.getUTCDay()] ?? "",
    month: MONTHS[date.getUTCMonth()] ?? "",
    dayOfMonth: date.getUTCDate(),
  };
}

export function activityBars(daily: DayTotal[], period: Period, today: string): ActivityBar[] {
  const byDay = new Map(daily.map((d) => [d.day, d.seconds]));
  return period.days.map((day) => {
    const seconds = byDay.get(day) ?? 0;
    const { weekday, month, dayOfMonth } = parts(day);
    return {
      day,
      label: period.view === "week" ? weekday : String(dayOfMonth),
      // Exact value: the bar must agree with the cards and the tooltip (which round down). A day
      // with very little study still gets a visible bar from the chart's minimum bar height.
      minutes: seconds / 60,
      isToday: day === today,
      tooltip: `${weekday}, ${month} ${dayOfMonth} · ${formatDuration(seconds)}`,
      total: formatDuration(seconds),
    };
  });
}

/** Minimum bar height in pixels (Recharts `minPointSize`): visible for any study, none for zero. */
export function minBarSize(minutes: number | null | undefined): number {
  return minutes && minutes > 0 ? 3 : 0;
}

/**
 * Y-axis width in pixels, wide enough for its longest tick label: "45m" (under an hour),
 * "1h 00m", "10h 00m". The axis rounds its top tick *up* past the data (50 min of study gets a
 * "1h 00m" tick), so the thresholds leave room for the next tick. A fixed width clipped them.
 */
export function yAxisWidth(bars: readonly { minutes: number }[]): number {
  const max = Math.max(0, ...bars.map((b) => b.minutes));
  if (max >= 480) return 64;
  if (max >= 40) return 56;
  return 40;
}

/** Y-axis ticks in minutes, shown as durations ("30m", "1h 00m"). */
export function formatMinutesTick(minutes: number): string {
  return formatDuration(minutes * 60);
}
