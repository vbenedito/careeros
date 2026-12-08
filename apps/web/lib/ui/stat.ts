import { formatDuration } from "@careeros/shared";

/** RDS-05 big-number stat: label, value, optional sub-line. */
export interface StatInput {
  label: string;
  /** Preformatted text, or a number (shown as a whole number). */
  value: string | number;
  subline?: string | undefined;
}

export interface StatView {
  label: string;
  value: string;
  subline: string | null;
}

export function buildStat({ label, value, subline }: StatInput): StatView {
  const text = typeof value === "number" ? String(Math.max(0, Math.trunc(value))) : value;
  const sub = subline?.trim();
  return { label, value: text, subline: sub ? sub : null };
}

/** A duration stat (EXT-UI-02 format). */
export function buildDurationStat(label: string, seconds: number, subline?: string): StatView {
  return buildStat({ label, value: formatDuration(seconds), subline });
}
