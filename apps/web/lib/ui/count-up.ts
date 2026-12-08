import { formatDuration } from "@careeros/shared";

/** RDS-04: how long the dashboard count-up runs. Short on purpose; it never blocks anything. */
export const COUNT_UP_MS = 500;

/** The number behind a stat, and which existing formatter shows it. */
export type CountSpec = { kind: "duration" | "integer"; target: number };

export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

/** The whole number to show `elapsedMs` into a count-up from `from` to `to`; `to` exactly at the end. */
export function countUpValue(
  from: number,
  to: number,
  elapsedMs: number,
  durationMs = COUNT_UP_MS,
): number {
  if (durationMs <= 0 || elapsedMs >= durationMs) return to;
  return Math.round(from + (to - from) * easeOutCubic(elapsedMs / durationMs));
}

/** The text for a number, with the same formatters the stat uses when it is not moving. */
export function formatCount(spec: CountSpec, value: number): string {
  return spec.kind === "duration" ? formatDuration(value) : String(Math.max(0, Math.trunc(value)));
}

/**
 * RDS-04: count up only when a number already on screen changes (period switch, new data), and
 * never under `prefers-reduced-motion: reduce`. The first render shows the final value at once.
 */
export function shouldCountUp(
  previous: CountSpec | null,
  next: CountSpec | null,
  reducedMotion: boolean,
): boolean {
  if (reducedMotion || !previous || !next) return false;
  return previous.kind === next.kind && previous.target !== next.target;
}
