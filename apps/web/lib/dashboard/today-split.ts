/**
 * RDS-22: today's time per site as one line under "Focus time by day": the top 3 sites, then
 * "Other", e.g. "LeetCode 48m, NeetCode 16m, YouTube 8m". Pure.
 */
import { formatDuration } from "@careeros/shared";
import type { DomainTotal } from "./data";

export const TODAY_SPLIT_TOP = 3;

/** Names people know the big study sites by; any other site is shown as its domain. */
const SITE_NAMES: Record<string, string> = {
  "leetcode.com": "LeetCode",
  "neetcode.io": "NeetCode",
  "youtube.com": "YouTube",
};

export function siteName(domain: string): string {
  return SITE_NAMES[domain] ?? domain;
}

/** `null` when there is no time today (the line is not drawn). */
export function todaySplit(domains: readonly DomainTotal[]): string | null {
  const withTime = domains.filter((d) => d.seconds > 0).sort((a, b) => b.seconds - a.seconds);
  if (withTime.length === 0) return null;
  const top = withTime.slice(0, TODAY_SPLIT_TOP);
  const other = withTime.slice(TODAY_SPLIT_TOP).reduce((sum, d) => sum + d.seconds, 0);
  const parts = top.map((d) => `${siteName(d.domain)} ${formatDuration(d.seconds)}`);
  if (other > 0) parts.push(`Other ${formatDuration(other)}`);
  return parts.join(", ");
}
