import { addDays, monthDay, weekdayShort } from "./dates";
import { buildStatusWord, type StatusTone, type StatusWordView } from "./status-word";

/** RDS-05 lane calendar: one row per network, one column per day. */
export interface Lane {
  id: string;
  label: string;
}

export interface LaneEntry {
  laneId: string;
  /** `YYYY-MM-DD` */
  day: string;
  /** Time of day, shown as given ("17:00"). */
  time?: string;
  tone: StatusTone;
  word: string;
}

export interface LaneCell {
  day: string;
  entry: { time: string | null; status: StatusWordView } | null;
  /** Accessible name: "Instagram, Mon 7 Dec: 17:00 Scheduled" or "... nothing planned". */
  label: string;
}

export interface LaneCalendarView {
  days: { day: string; label: string }[];
  lanes: { id: string; label: string; cells: LaneCell[] }[];
  /** A day with no entry on any lane says so in words (RDS-31). */
  emptyDayNotes: string[];
}

/** "Sat 12 Dec" */
export function dayLabel(day: string): string {
  const [month, date] = monthDay(day).split(" ") as [string, string];
  return `${weekdayShort(day)} ${date} ${month}`;
}

export function buildLaneCalendar(
  startDay: string,
  dayCount: number,
  lanes: readonly Lane[],
  entries: readonly LaneEntry[],
  /** What a missing item is called in the note, e.g. "video"; and what a lane is called ("network"). */
  nouns: { item: string; lane: string } = { item: "video", lane: "network" },
): LaneCalendarView {
  const days = Array.from({ length: dayCount }, (_, i) => {
    const day = addDays(startDay, i);
    return { day, label: dayLabel(day) };
  });
  const key = (laneId: string, day: string) => `${laneId}|${day}`;
  const entryAt = new Map(entries.map((e) => [key(e.laneId, e.day), e]));

  const laneViews = lanes.map((lane) => ({
    id: lane.id,
    label: lane.label,
    cells: days.map(({ day, label }): LaneCell => {
      const entry = entryAt.get(key(lane.id, day));
      if (!entry) return { day, entry: null, label: `${lane.label}, ${label}: nothing planned` };
      const status = buildStatusWord(entry.tone, entry.word);
      const time = entry.time ?? null;
      return {
        day,
        entry: { time, status },
        label: `${lane.label}, ${label}: ${time ? `${time} ` : ""}${status.word}`,
      };
    }),
  }));

  const emptyDayNotes = days
    .filter(({ day }) => !lanes.some((lane) => entryAt.has(key(lane.id, day))))
    .map(({ label }) => `${label} has no ${nouns.item} yet on any ${nouns.lane}.`);

  return { days, lanes: laneViews, emptyDayNotes };
}
