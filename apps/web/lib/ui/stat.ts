import { formatDuration } from "@careeros/shared";
import type { CountSpec } from "./count-up";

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
  /** The number behind `value`, when it is one (RDS-04 count-up); absent for words. */
  count?: CountSpec;
}

export function buildStat({ label, value, subline }: StatInput): StatView {
  const text = typeof value === "number" ? String(Math.max(0, Math.trunc(value))) : value;
  const sub = subline?.trim();
  const view: StatView = { label, value: text, subline: sub ? sub : null };
  if (typeof value === "number")
    view.count = { kind: "integer", target: Math.max(0, Math.trunc(value)) };
  return view;
}

/** A duration stat (EXT-UI-02 format). */
export function buildDurationStat(label: string, seconds: number, subline?: string): StatView {
  const view = buildStat({ label, value: formatDuration(seconds), subline });
  view.count = {
    kind: "duration",
    target: Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0)),
  };
  return view;
}
