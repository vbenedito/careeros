import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { LoadError } from "@/components/dashboard/load-error";
import { TimeZoneGate, type TimeZoneStatus, UtcHint } from "@/components/dashboard/time-zone-sync";
import { DiagnosisSkeleton } from "@/components/diagnosis/diagnosis-skeleton";
import { MetricsPanel, ProfileStrip, SetupPanel } from "@/components/diagnosis/panels";
import { TopicsPanel } from "@/components/diagnosis/topics-panel";
import { WeeklySummary } from "@/components/diagnosis/weekly-summary";
import {
  FALLBACK_TZ,
  isValidTimeZone,
  resolveTimeZone,
  TZ_COOKIE,
} from "@/lib/dashboard/time-zone";
import { loadDiagnosis } from "@/lib/diagnosis/load";
import { buildDiagnosisView } from "@/lib/diagnosis/view";
import { diagnosisEnabled, extensionFeatureLive, leetcodeImportEnabled } from "@/lib/env";
import { problemsCopy } from "@/lib/problems/copy";
import { loadProblemSetting } from "@/lib/problems/data";
import { createClient } from "@/lib/supabase/server";

// DGN-56, DGN-12: the switches are read per request; never prerender this page.
export const dynamic = "force-dynamic";

/** DASH-19, DGN-46: the numbers first; the weekly paragraph is asked for after the page shows. */
export default async function DiagnosisPage() {
  if (!diagnosisEnabled()) notFound();
  const supabase = await createClient();
  const tzCookie = (await cookies()).get(TZ_COOKIE)?.value;
  let timeZone = resolveTimeZone(tzCookie);
  // DASH-07, as on the dashboard: no cookie = first visit; an unusable one = UTC and the hint.
  let tzStatus: TimeZoneStatus =
    tzCookie === undefined ? "unresolved" : isValidTimeZone(tzCookie) ? "viewer" : "fallback";
  const released = extensionFeatureLive("problemTracking");
  let [result, problemSetting] = await Promise.all([
    loadDiagnosis(supabase, timeZone),
    released ? loadProblemSetting(supabase) : Promise.resolve("unknown" as const),
  ]);
  if (!result.ok && result.reason === "invalid-time-zone" && timeZone !== FALLBACK_TZ) {
    timeZone = FALLBACK_TZ;
    tzStatus = "fallback";
    result = await loadDiagnosis(supabase, timeZone);
  }
  const neetCode = extensionFeatureLive("problemTrackingNeetCode");
  const view = result.ok
    ? buildDiagnosisView({
        diagnosis: result.diagnosis,
        goal: result.goal,
        hasUsername: result.hasUsername,
        importEnabled: leetcodeImportEnabled(),
        timeZone,
        neetCode,
        trackingOffLabel: problemSetting === "off" ? problemsCopy(neetCode).settingLabel : null,
      })
    : null;

  return (
    <TimeZoneGate status={tzStatus} skeleton={<DiagnosisSkeleton />}>
      <PageHeader title="Diagnosis" />
      <main className="flex max-w-4xl flex-col gap-4 p-4 md:p-6">
        <UtcHint />
        {view ? (
          <>
            {view.setup ? <SetupPanel setup={view.setup} /> : null}
            {view.profile ? <ProfileStrip profile={view.profile} /> : null}
            <WeeklySummary />
            <MetricsPanel metrics={view.metrics} goalText={view.goalText} />
            <TopicsPanel rows={view.topics} notes={view.notes} />
          </>
        ) : (
          <LoadError
            kind={!result.ok && result.reason === "permanent" ? "permanent" : "temporary"}
            retryHref="/diagnosis"
            title="Couldn't load your diagnosis"
            temporaryText="The connection to the server failed. Your data is safe. Try again in a moment."
            permanentText="Something on our side needs fixing, so trying again won't help yet. Your data is safe. Check back later."
          />
        )}
      </main>
    </TimeZoneGate>
  );
}
