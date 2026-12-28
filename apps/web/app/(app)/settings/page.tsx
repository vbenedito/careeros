import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { AccountSettings } from "@/components/settings/account-settings";
import { DiagnosisGoal } from "@/components/settings/diagnosis-goal";
import { ExtensionSettings } from "@/components/settings/extension-settings";
import { LeetCodeUsername, WeeklySummarySwitch } from "@/components/settings/leetcode-username";
import { ProblemSites } from "@/components/settings/problem-sites";
import { ProblemsSetting } from "@/components/settings/problems-setting";
import { TrackedSites } from "@/components/settings/tracked-sites";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isRecentSignIn } from "@/lib/auth/recent-sign-in";
import { isAuthProvider } from "@/lib/auth/routes";
import {
  aiEnabled,
  diagnosisEnabled,
  extensionFeatureLive,
  extensionId,
  leetcodeImportEnabled,
} from "@/lib/env";
import { SUMMARY_SWITCH_COPY, USERNAME_COPY } from "@/lib/leetcode/card";
import { loadDiagnosisSettings } from "@/lib/leetcode/settings-data";
import { problemsCopy } from "@/lib/problems/copy";
import { hasStoredProblems, loadProblemSetting, loadProblemSiteRules } from "@/lib/problems/data";
import { isProblemDomainTracked } from "@/lib/problems/settings";
import { SITE_COPY } from "@/lib/problems/sites";
import { providerLabel } from "@/lib/settings/account";
import { GOAL_COPY } from "@/lib/settings/goal";
import { createClient } from "@/lib/supabase/server";

// ENV-05c: the gate reads EXTENSION_STORE_VERSION per request; never prerender this page.
export const dynamic = "force-dynamic";

/**
 * DASH-12..14, DASH-20. Data is loaded with the user's session (DASH-15, RLS applies).
 * Heading outline (#78): h1 Settings → h2 per card → h3 inside a card (Delete account).
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();
  // PRB-23, ENV-05c: read per request (this page is dynamic). Not live in the store = no problems card and no
  // reads for it.
  const released = extensionFeatureLive("problemTracking");
  // ENV-05c: the NeetCode copy and the per-site check need the later store version.
  const neetCode = released && extensionFeatureLive("problemTrackingNeetCode");
  // ENV-05c, PSR-21: "Problem sites" needs extension 0.4.0 in the store.
  const rulesLive = released && extensionFeatureLive("problemRules");
  const copy = problemsCopy(neetCode);
  // DGN-56: off = no Diagnosis cards and none of their reads. Neither needs the extension.
  const diagnosisLive = diagnosisEnabled();
  const [{ data: claims }, sites, problemSetting, storedProblems, siteRules, diagnosis] =
    await Promise.all([
      supabase.auth.getClaims(),
      supabase.from("tracked_domains").select("id, domain").order("domain"),
      released ? loadProblemSetting(supabase) : Promise.resolve("unknown" as const),
      released ? hasStoredProblems(supabase) : Promise.resolve(false),
      rulesLive ? loadProblemSiteRules(supabase) : Promise.resolve(null),
      diagnosisLive ? loadDiagnosisSettings(supabase) : Promise.resolve(null),
    ]);
  const user = claims?.claims;
  if (!user) redirect("/sign-in");
  const email = typeof user.email === "string" ? user.email : "";
  // AUTH-14: offer every provider linked to the account (the first one used is listed first).
  const linked = [user.app_metadata?.provider, ...(user.app_metadata?.providers ?? [])].filter(
    isAuthProvider,
  );
  const reauthProviders =
    linked.length > 0 ? [...new Set(linked)] : (["google", "github"] as const);

  return (
    <>
      <PageHeader title="Settings" />
      <main className="flex max-w-3xl flex-col gap-4 p-4 md:p-6">
        <Card aria-labelledby="sites-title">
          <CardHeader>
            <CardTitle id="sites-title" variant="section">
              Tracked sites
            </CardTitle>
          </CardHeader>
          <CardContent>
            {sites.error ? (
              <p role="alert" className="text-sm">
                Couldn't load your sites. Reload the page to try again.
              </p>
            ) : (
              <TrackedSites sites={sites.data} />
            )}
          </CardContent>
        </Card>
        {released ? (
          <Card id="problems" aria-labelledby="problems-title" className="scroll-mt-4">
            <CardHeader>
              <CardTitle id="problems-title" variant="section">
                {copy.settingsTitle}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {problemSetting === "unknown" ? (
                <p role="alert" className="text-sm">
                  Couldn't load this setting. Reload the page to try again.
                </p>
              ) : (
                <ProblemsSetting
                  enabled={problemSetting === "on"}
                  hasStoredProblems={storedProblems}
                  neetCode={neetCode}
                  // When the sites could not load, do not claim a problem site is missing.
                  siteTracked={
                    sites.error
                      ? true
                      : isProblemDomainTracked(
                          sites.data.map((s) => s.domain),
                          neetCode,
                        )
                  }
                />
              )}
            </CardContent>
          </Card>
        ) : null}
        {diagnosis ? (
          <>
            <Card id="leetcode" aria-labelledby="leetcode-title" className="scroll-mt-4">
              <CardHeader>
                <CardTitle id="leetcode-title" variant="section">
                  {USERNAME_COPY.title}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {diagnosis.profile ? (
                  <LeetCodeUsername
                    username={diagnosis.profile.username}
                    importedAt={diagnosis.profile.importedAt}
                    nextImportAt={diagnosis.nextImportAt}
                    importEnabled={leetcodeImportEnabled()}
                  />
                ) : (
                  <p role="alert" className="text-sm">
                    {USERNAME_COPY.loadError}
                  </p>
                )}
                {diagnosis.profile ? (
                  <div className="border-t border-border pt-4">
                    {diagnosis.summary === "unknown" ? (
                      <p role="alert" className="text-sm">
                        {SUMMARY_SWITCH_COPY.loadError}
                      </p>
                    ) : (
                      <WeeklySummarySwitch
                        on={diagnosis.summary === "on"}
                        aiEnabled={aiEnabled()}
                      />
                    )}
                  </div>
                ) : null}
              </CardContent>
            </Card>
            <Card id="diagnosis-goal" aria-labelledby="goal-title" className="scroll-mt-4">
              <CardHeader>
                <CardTitle id="goal-title" variant="section">
                  {GOAL_COPY.title}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {diagnosis.goal === null ? (
                  <p role="alert" className="text-sm">
                    {GOAL_COPY.loadError}
                  </p>
                ) : (
                  <DiagnosisGoal goal={diagnosis.goal} />
                )}
              </CardContent>
            </Card>
          </>
        ) : null}
        {rulesLive ? (
          <Card id="problem-sites" aria-labelledby="problem-sites-title" className="scroll-mt-4">
            <CardHeader>
              <CardTitle id="problem-sites-title" variant="section">
                {SITE_COPY.title}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {siteRules === null || sites.error ? (
                <p role="alert" className="text-sm">
                  Couldn't load your problem sites. Reload the page to try again.
                </p>
              ) : (
                <ProblemSites rules={siteRules} trackedDomains={sites.data.map((s) => s.domain)} />
              )}
            </CardContent>
          </Card>
        ) : null}
        <Card aria-labelledby="extension-title">
          <CardHeader>
            <CardTitle id="extension-title" variant="section">
              Extension
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ExtensionSettings extensionId={extensionId()} userEmail={email || null} />
          </CardContent>
        </Card>
        <Card aria-labelledby="account-title">
          <CardHeader>
            <CardTitle id="account-title" variant="section">
              Account
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AccountSettings
              email={email}
              provider={providerLabel(user.app_metadata?.provider)}
              deleteMismatch={error === "delete"}
              deleteFailed={error === "failed"}
              recentSignIn={isRecentSignIn(user, Date.now())}
              reauthProviders={reauthProviders}
              reauthRequired={error === "reauth"}
            />
          </CardContent>
        </Card>
      </main>
    </>
  );
}
