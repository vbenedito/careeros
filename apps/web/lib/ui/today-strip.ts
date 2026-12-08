import type { StatView } from "./stat";
import { buildDurationStat, buildStat } from "./stat";

/** The extension status words of DASH-13. */
export type ExtensionStatus = "Connected" | "Not installed" | "Not connected" | "Checking…";

export interface TodayStripInput {
  todaySeconds: number;
  periodLabel: string;
  periodSeconds: number;
  /** Problems studied this period; `null` while problem tracking is off (the cell is hidden). */
  problemsStudied: number | null;
  extension: ExtensionStatus;
  /** Optional line under the extension status (the account, or what to do). */
  extensionNote?: string | undefined;
}

export interface TodayStripCell extends StatView {
  id: "today" | "period" | "problems" | "extension";
}

/** RDS-05, RDS-21: Today, the period total, problems studied (only when tracking), extension status. */
export function buildTodayStrip(input: TodayStripInput): TodayStripCell[] {
  const cells: TodayStripCell[] = [
    { id: "today", ...buildDurationStat("Today", input.todaySeconds) },
    { id: "period", ...buildDurationStat(input.periodLabel, input.periodSeconds) },
  ];
  if (input.problemsStudied !== null) {
    cells.push({
      id: "problems",
      ...buildStat({ label: "Problems studied", value: input.problemsStudied }),
    });
  }
  cells.push({
    id: "extension",
    ...buildStat({ label: "Extension", value: input.extension, subline: input.extensionNote }),
  });
  return cells;
}
