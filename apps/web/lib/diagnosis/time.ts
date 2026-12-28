/** Dates of the Diagnosis screens, always in one given zone (DASH-07). Pure. */
const format = (iso: string, timeZone: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone }).format(new Date(iso));

/** "Dec 27, 2026" */
export function formatDate(iso: string, timeZone: string): string {
  return format(iso, timeZone, { month: "short", day: "numeric", year: "numeric" });
}

/** "Dec 27, 2026, 3:15 PM"; with `UTC` after it when the zone is UTC, so nobody reads it as local. */
export function formatDateTime(iso: string, timeZone: string): string {
  const text = format(iso, timeZone, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return timeZone === "UTC" ? `${text} UTC` : text;
}
