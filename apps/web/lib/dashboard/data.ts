/**
 * Dashboard data (DASH-06..09, DASH-15, RDS-22, RDS-24): four reads of the two existing RPCs per
 * page load with the user's session (RLS). No new RPC. Server-only; no client cache.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { errorFields, logServerError } from "@/lib/log";
import { classifyLoadError, type LoadErrorKind } from "./load-error";
import type { Period } from "./period";
import { addDays } from "./period";

export interface DayTotal {
  day: string;
  seconds: number;
}
export interface DomainTotal {
  domain: string;
  seconds: number;
}

export interface DashboardData {
  /** Today's total, independent of the selected period (DASH-06 (1), RDS-21). */
  todaySeconds: number;
  /** Today's time per site, largest first, for the line under the chart (RDS-22). */
  todayDomains: DomainTotal[];
  /** The last `CALENDAR_DAYS` days up to today, zero-filled, for the study calendar (RDS-24, DASH-07). */
  calendar: DayTotal[];
  /** One row per day of the period, zero-filled (DATA-10). */
  daily: DayTotal[];
  /** Largest first (DATA-11). */
  domains: DomainTotal[];
  periodSeconds: number;
}

export type DashboardResult =
  | { ok: true; data: DashboardData }
  /**
   * `invalid-time-zone`: the database does not know the zone (its list can differ from Node's).
   * `temporary` / `permanent`: whether a retry can help (#70, `classifyLoadError`).
   */
  | { ok: false; reason: "invalid-time-zone" | LoadErrorKind };

/** RDS-24: `RDS_HEATMAP_WEEKS` weeks. `get_daily_totals` allows at most 92 days. */
export const CALENDAR_DAYS = 84;

export async function loadDashboard(
  supabase: SupabaseClient,
  period: Period,
  today: string,
  timeZone: string,
): Promise<DashboardResult> {
  const range = { p_from: period.from, p_to: period.to, p_tz: timeZone };
  const [daily, domains, calendarRows, todayDomainRows] = await Promise.all([
    supabase.rpc("get_daily_totals", range),
    supabase.rpc("get_domain_totals", range),
    // The study calendar (RDS-24); its last row is today, which may be outside the selected period.
    supabase.rpc("get_daily_totals", {
      p_from: addDays(today, -(CALENDAR_DAYS - 1)),
      p_to: today,
      p_tz: timeZone,
    }),
    // Today's split by site (RDS-22).
    supabase.rpc("get_domain_totals", { p_from: today, p_to: today, p_tz: timeZone }),
  ]);
  const failed = [daily, domains, calendarRows, todayDomainRows].find((r) => r.error);
  if (failed?.error) {
    const { error, status } = failed;
    if (error.message === "INVALID_TIME_ZONE") return { ok: false, reason: "invalid-time-zone" };
    logServerError("dashboard.load_failed", { ...errorFields(error), status });
    return { ok: false, reason: classifyLoadError({ status, code: error.code }) };
  }

  const days = ((daily.data ?? []) as { day: string; seconds: number | string }[]).map((r) => ({
    day: r.day,
    seconds: Number(r.seconds),
  }));
  const byDomain = ((domains.data ?? []) as { domain: string; seconds: number | string }[]).map(
    (r) => ({ domain: r.domain, seconds: Number(r.seconds) }),
  );
  const calendar = ((calendarRows.data ?? []) as { day: string; seconds: number | string }[]).map(
    (r) => ({ day: r.day, seconds: Number(r.seconds) }),
  );
  const todayDomains = (
    (todayDomainRows.data ?? []) as { domain: string; seconds: number | string }[]
  ).map((r) => ({ domain: r.domain, seconds: Number(r.seconds) }));
  const todaySeconds = calendar.find((d) => d.day === today)?.seconds ?? 0;
  return {
    ok: true,
    data: {
      todaySeconds,
      todayDomains,
      calendar,
      daily: days,
      domains: byDomain,
      periodSeconds: days.reduce((sum, d) => sum + d.seconds, 0),
    },
  };
}
