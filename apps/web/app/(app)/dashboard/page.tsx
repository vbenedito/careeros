import { cookies } from "next/headers";
import { PageHeader } from "@/components/app/page-header";
import { ActivityChart } from "@/components/dashboard/activity-chart";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { EmptyState } from "@/components/dashboard/empty-state";
import { LoadError } from "@/components/dashboard/load-error";
import { PeriodSelector } from "@/components/dashboard/period-selector";
import { ProblemsAnnouncement } from "@/components/dashboard/problems-announcement";
import { ProblemsCard } from "@/components/dashboard/problems-card";
import { SiteTime } from "@/components/dashboard/site-time";
import { TimeZoneGate, type TimeZoneStatus, UtcHint } from "@/components/dashboard/time-zone-sync";
import { TodayStripLive } from "@/components/dashboard/today-strip-live";
import { Heatmap } from "@/components/ui/heatmap";
import { Panel } from "@/components/ui/panel";
import { activityBars } from "@/lib/dashboard/activity";
import { loadDashboard } from "@/lib/dashboard/data";
import { periodHref, resolvePeriod } from "@/lib/dashboard/period";
import { platformSlices } from "@/lib/dashboard/platforms";
import {
  FALLBACK_TZ,
  isValidTimeZone,
  resolveTimeZone,
  TZ_COOKIE,
  todayIn,
} from "@/lib/dashboard/time-zone";
import { todaySplit } from "@/lib/dashboard/today-split";
import { extensionFeatureLive, extensionId } from "@/lib/env";
import { loadProblemRuleLabels, loadProblemSetting, loadProblems } from "@/lib/problems/data";
import { showProblemsCard } from "@/lib/problems/settings";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

// ENV-05c: the gate reads EXTENSION_STORE_VERSION per request; never prerender this page.
export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string }>;
}) {
  const params = await searchParams;
  // PRB-23, ENV-05c: read per request (this page is dynamic). Not live in the store = the dashboard as before
  // problem tracking: no announcement, no card, and no setting read.
  const released = extensionFeatureLive("problemTracking");
  // ENV-05c: the NeetCode copy (title, site on each row) needs the later store version.
  const neetCode = released && extensionFeatureLive("problemTrackingNeetCode");
  // ENV-05c, PSR-21: the labels of the user's problem rules need extension 0.4.0 in the store.
  const rulesLive = released && extensionFeatureLive("problemRules");
  const supabase = await createClient();
  const tzCookie = (await cookies()).get(TZ_COOKIE)?.value;
  let timeZone = resolveTimeZone(tzCookie);
  // No cookie yet = first visit (skeleton until the zone is known); an unusable one = UTC + hint.
  let tzStatus: TimeZoneStatus =
    tzCookie === undefined ? "unresolved" : isValidTimeZone(tzCookie) ? "viewer" : "fallback";
  let today = todayIn(timeZone);
  let period = resolvePeriod(params, today);
  let [user, result, problemSetting] = await Promise.all([
    getCurrentUser(),
    loadDashboard(supabase, period, today, timeZone),
    released ? loadProblemSetting(supabase) : Promise.resolve("unknown" as const),
  ]);
  // DASH-07: a zone Node accepts but the database does not know falls back to UTC instead of
  // breaking the page for as long as the cookie lives.
  if (!result.ok && result.reason === "invalid-time-zone" && timeZone !== FALLBACK_TZ) {
    timeZone = FALLBACK_TZ;
    today = todayIn(timeZone);
    period = resolvePeriod(params, today);
    result = await loadDashboard(supabase, period, today, timeZone);
    tzStatus = "fallback";
  }

  // DASH-17: the list comes after the zone is final; while the setting is off the card is hidden.
  const problems =
    released && result.ok && showProblemsCard(problemSetting)
      ? await loadProblems(
          supabase,
          period,
          timeZone,
          neetCode,
          // PSR-14, PSR-21: labels of the user's rules only while problem rules are live.
          rulesLive ? await loadProblemRuleLabels(supabase) : new Map(),
        )
      : null;
  const problemsCard = problems ? (
    <ProblemsCard
      rows={problems.ok ? problems.rows : []}
      {...(problems.ok ? {} : { error: problems.reason })}
      retryHref={periodHref(period.view, period.anchor)}
      neetCode={neetCode}
    />
  ) : null;

  // RDS-21: problems studied = the rows of DASH-17; the cell is hidden while tracking is off or the list failed.
  const problemsStudied = problems?.ok ? problems.rows.length : null;
  // RDS-24: shown when there is any time in the 84 days (or in this period), not as an empty grid.
  const hasCalendarTime = result.ok && result.data.calendar.some((d) => d.seconds > 0);

  return (
    // DASH-07 (#70): a first visit shows the skeleton, not UTC days, until the zone is known.
    <TimeZoneGate status={tzStatus} skeleton={<DashboardSkeleton />}>
      <PageHeader title="Dashboard" actions={<PeriodSelector period={period} today={today} />} />
      <main className="flex flex-col gap-4 p-4 md:p-6">
        {/* DASH-18, RDS-25: only while the setting is off (not when it is on or could not be read). */}
        {released && problemSetting === "off" ? <ProblemsAnnouncement neetCode={neetCode} /> : null}
        <UtcHint />
        {result.ok ? (
          <>
            <TodayStripLive
              extensionId={extensionId()}
              userEmail={user?.email ?? null}
              todaySeconds={result.data.todaySeconds}
              periodLabel={period.label}
              periodSeconds={result.data.periodSeconds}
              problemsStudied={problemsStudied}
            />
            {result.data.periodSeconds > 0 ? (
              <>
                <ActivityChart
                  bars={activityBars(result.data.daily, period, today)}
                  todaySplit={todaySplit(result.data.todayDomains)}
                />
                {/* RDS-23: Time by site and Problems side by side from 1024 px, stacked below. */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <SiteTime
                    slices={platformSlices(result.data.domains)}
                    className={problemsCard ? undefined : "lg:col-span-2"}
                  />
                  {problemsCard}
                </div>
              </>
            ) : (
              <>
                <EmptyState extensionId={extensionId()} userEmail={user?.email ?? null} />
                {problemsCard}
              </>
            )}
            {hasCalendarTime ? (
              <Panel title="Study calendar, last 12 weeks">
                <Heatmap today={today} totals={result.data.calendar} />
              </Panel>
            ) : null}
          </>
        ) : (
          <LoadError
            kind={result.reason === "permanent" ? "permanent" : "temporary"}
            retryHref={periodHref(period.view, period.anchor)}
          />
        )}
      </main>
    </TimeZoneGate>
  );
}
