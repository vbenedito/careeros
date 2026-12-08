/** Calendar-date helpers on `YYYY-MM-DD` strings; UTC maths so no time zone shifts a day. */
const DAY_MS = 86_400_000;

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written `YYYY-MM-DD` (rejects `2026-02-30`, `2026-1-5`, years before 1000). */
export function isValidDay(day: unknown): day is string {
  if (typeof day !== "string" || !DAY_PATTERN.test(day) || day < "1000-01-01") return false;
  const [y, m, d] = day.split("-").map(Number);
  return formatDay(new Date(Date.UTC(y as number, (m as number) - 1, d as number))) === day;
}

/** Throws a `RangeError` for anything that is not a real `YYYY-MM-DD` date, so a bad string never becomes `NaN` days. */
export function parseDay(day: string): Date {
  if (!isValidDay(day)) throw new RangeError(`Not a calendar day (YYYY-MM-DD): ${String(day)}`);
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y as number, (m as number) - 1, d as number));
}

export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return formatDay(new Date(parseDay(day).getTime() + n * DAY_MS));
}

/** 0 = Monday ... 6 = Sunday. */
export function mondayIndex(day: string): number {
  return (parseDay(day).getUTCDay() + 6) % 7;
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function weekdayShort(day: string): string {
  return WEEKDAY[parseDay(day).getUTCDay()] as string;
}

/** "Dec 1" */
export function monthDay(day: string): string {
  const d = parseDay(day);
  return `${MONTH[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
