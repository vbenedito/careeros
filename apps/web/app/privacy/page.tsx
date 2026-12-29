import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { diagnosisPrivacy } from "@/lib/diagnosis/privacy";
import { aiProvider, diagnosisEnabled, extensionFeatureLive, privacyConfig } from "@/lib/env";
import { SITE_PRIVACY } from "@/lib/problems/sites";

/** Rendered per request so the problem-tracking copy follows EXTENSION_STORE_VERSION (PRB-23). */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Privacy · CareerOS",
  robots: { index: true, follow: true },
};

/** The date of the diagnosis text (#326), which every state below shows. */
const UPDATED = "December 29, 2026";

/**
 * SEC-13: plain-language privacy notice (LGPD). Public: no sign-in needed. Server-rendered per
 * request (`next build` lists it as dynamic), so the problem-tracking copy follows
 * `EXTENSION_STORE_VERSION` of the running deployment (ENV-05c, PRB-23). Three states: before
 * 0.3.0 no problem copy; 0.3.0 the LeetCode copy; 0.3.1 the LeetCode and NeetCode copy (PRB-22).
 * The diagnosis text (#326) needs no extension and is in every state: it is live before
 * `DIAGNOSIS_ENABLED` is turned on (DGN-12, DGN-44, DGN-56). It names the AI provider in use (DGN-57).
 */
export default function PrivacyPage() {
  // DGN-57: the AI provider in use, from the running deployment's setting.
  const diagnosis = diagnosisPrivacy(aiProvider());
  const problems = extensionFeatureLive("problemTracking");
  const neetCode = problems && extensionFeatureLive("problemTrackingNeetCode");
  // ENV-05c, PSR-21, SEC-13: the problem sites the user adds need extension 0.4.0 in the store.
  const rules = neetCode && extensionFeatureLive("problemRules");
  // DGN-56: the screens may still be hidden; the text says so instead of describing them as open.
  const diagnosisOpen = diagnosisEnabled();
  const setting = neetCode ? "Track coding problems" : "Track LeetCode problems";
  const { controller, contactEmail, dataRegion } = privacyConfig();
  const contact = contactEmail ? (
    <a href={`mailto:${contactEmail}`} className="text-primary underline-offset-4 hover:underline">
      {contactEmail}
    </a>
  ) : (
    <NotConfigured what="contact email" />
  );

  return (
    <div className="min-h-svh">
      <header className="flex h-14 items-center gap-2 border-b border-border px-4">
        <a href="/" className="font-semibold tracking-tight">
          CareerOS
        </a>
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto flex max-w-2xl flex-col gap-8 p-4 py-8 text-sm leading-relaxed md:p-6 md:py-10">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Privacy</h1>
          <p className="text-muted-foreground">Last updated {UPDATED}.</p>
          <p>
            CareerOS measures how much time you spend studying on the websites you choose. This page
            explains what that involves, in plain language.
          </p>
        </div>

        <Section title="Who is responsible">
          <p>
            CareerOS is run by {controller ?? <NotConfigured what="controller name" />}, the data
            controller under Brazil's General Data Protection Law (LGPD). For any privacy question
            or request, write to {contact}.
          </p>
        </Section>

        <Section title="What we collect and why">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border">
                <th className="py-2 pr-4 font-medium">Data</th>
                <th className="py-2 font-medium">Why</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border align-top">
              <Row data="Email, sign-in provider, account ids, name and avatar from Google or GitHub">
                Your account. Name and avatar come with the sign-in; CareerOS does not use them.
              </Row>
              <Row data="Sign-in records with IP address and browser, kept by Supabase">
                Keeping sign-in secure. CareerOS itself does not read them.
              </Row>
              <Row data="Web request logs with IP address, kept by Vercel">
                Running the dashboard; kept for a short time
              </Row>
              <Row data="Page views on this website: the page visited, the referring site, country, device and browser type, counted by Vercel Web Analytics without cookies">
                Knowing how many people visit the website and which pages they use
              </Row>
              <Row data="The sites you choose to track (e.g. leetcode.com)">
                Knowing where your study time counts
              </Row>
              <Row data="Study periods: tracked site, start and end time, a random device id">
                Your totals and charts — this is the product
              </Row>
              {problems ? (
                <>
                  <Row data={`Your ${setting} setting: on or off, and when it changed`}>
                    Saving problem names only when you want it
                  </Row>
                  <Row
                    data={
                      neetCode
                        ? "Only if you turn on Track coding problems: the problem name in a LeetCode or NeetCode address (for example two-sum), saved with the study period"
                        : "Only if you turn on Track LeetCode problems: the problem name in a LeetCode address (for example two-sum), saved with the study period"
                    }
                  >
                    {neetCode
                      ? "Showing your time per problem"
                      : "Showing your time per LeetCode problem"}
                  </Row>
                  {rules ? <Row data={SITE_PRIVACY.tableData}>{SITE_PRIVACY.tableWhy}</Row> : null}
                  <Row
                    data={`In your browser only: a small flag (in localStorage) that hides the announcement about ${neetCode ? "coding" : "LeetCode"} problems once you dismiss it`}
                  >
                    A display preference. It stays in that browser and is never sent to CareerOS
                  </Row>
                </>
              ) : null}
              {diagnosis.rows.map(({ data, why }) => (
                <Row key={data} data={data}>
                  {why}
                </Row>
              ))}
              <Row data="In the extension, on your computer: its sign-in, settings, a random device id, your tracked-site list, today's study periods and periods waiting to upload">
                Staying connected and not losing time while offline
              </Row>
            </tbody>
          </table>
          <p>
            {problems
              ? `Nothing else. Apart from ${rules ? SITE_PRIVACY.nothingElse : `the ${neetCode ? "problem name" : "LeetCode problem name"} described below`}, the extension never records full addresses (paths or search terms), page titles or content, keystrokes, form data, passwords or screenshots, and never stores or sends the names of sites you have not chosen. It does not read pages at all, and it never tracks incognito windows.`
              : "Nothing else. The extension never records full addresses (paths or search terms), page titles or content, keystrokes, form data, passwords or screenshots, and never stores or sends the names of sites you have not chosen. It does not read pages at all, and it never tracks incognito windows."}
          </p>
          <p>
            The website (this page, the home page, sign-in and the dashboard) uses Vercel Web
            Analytics to count page views: which pages are visited, the referring site, the country,
            and the device and browser type. It sets no cookies and uses no personal identifiers.
            Sign-in callbacks and the extension connection page are not counted. On the sign-in
            page, dashboard and settings, web addresses are sent without their details (only the
            selected period and campaign tags are kept); the home page is counted as visited. The
            extension sends no analytics. There are no advertising scripts.
          </p>
        </Section>

        {problems ? (
          <Section
            title={neetCode ? "Coding problems (LeetCode and NeetCode)" : "LeetCode problems"}
          >
            <p>
              {neetCode
                ? "Track coding problems is off until you turn it on in Settings. When it is on, the extension reads the problem name from the address of a leetcode.com or neetcode.io tab (for example two-sum in leetcode.com/problems/two-sum/) and saves only that name with your study time. Only these two sites count: lookalike addresses, such as neetcode.io.example.com, never do. The rest of the address is never stored or sent."
                : "Track LeetCode problems is off until you turn it on in Settings. When it is on, the extension reads the problem name from the address of a leetcode.com tab (for example two-sum in leetcode.com/problems/two-sum/) and saves only that name with your study time. The rest of the address is never stored or sent."}
            </p>
            <p>
              Turning it off stops new problem names. When you turn it off, you can also choose to
              delete your whole problem history. Your study time stays either way. If you keep the
              history, the problem names stay until you delete your account.
            </p>
          </Section>
        ) : null}

        {rules ? (
          <Section title={SITE_PRIVACY.sectionTitle}>
            {SITE_PRIVACY.paragraphs.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </Section>
        ) : null}

        <Section title={diagnosis.importTitle}>
          {diagnosisOpen ? null : <p>{diagnosis.notYet}</p>}
          {diagnosis.importParagraphs.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {problems ? <p>{diagnosis.trackedProblems}</p> : null}
          <p>
            {diagnosis.notVerified} {contact}.
          </p>
          <p>{diagnosis.removal}</p>
        </Section>

        <Section title={diagnosis.summaryTitle}>
          {diagnosis.summaryParagraphs.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </Section>

        <Section title="Legal basis">
          <p>
            We process this data to provide the service you signed up for (LGPD, article 7, item V).{" "}
            {diagnosis.legalBasis}
          </p>
          <p>
            Page-view counts serve our legitimate interest in knowing how the website is used
            (article 7, item IX).
          </p>
        </Section>

        <Section title="Who processes it and where">
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>
              <strong className="font-medium">Supabase</strong> stores your account, study and
              diagnosis data, in the {dataRegion ?? <NotConfigured what="data region" />} region.
            </li>
            <li>
              <strong className="font-medium">Vercel</strong> hosts the website and dashboard and
              counts page views (Web Analytics).
            </li>
            <li>
              <strong className="font-medium">Google</strong> and{" "}
              <strong className="font-medium">GitHub</strong> sign you in; they share your email and
              basic profile with CareerOS.
            </li>
            <li>
              <strong className="font-medium">LeetCode</strong> {diagnosis.leetcode}
            </li>
            <li>
              <strong className="font-medium">{diagnosis.provider.name}</strong>{" "}
              {diagnosis.provider.text}{" "}
              <a
                href={diagnosis.provider.subprocessorsUrl}
                rel="noreferrer"
                className="text-primary underline-offset-4 hover:underline"
              >
                {diagnosis.subprocessors}
              </a>{" "}
              are listed on its website.
            </li>
          </ul>
          <p>
            These providers may process data outside Brazil (international transfer), under their
            own safeguards. Your data is never sold or shared for marketing.
          </p>
          <p>{diagnosis.transfer}</p>
        </Section>

        <Section title="How long we keep it">
          <p>
            Until you delete it, as described above, or delete your account. Our own weekly backups
            are encrypted and kept for 90 days, so deleted data disappears from them within 90 days.
            Logs kept by Supabase and Vercel expire according to their own retention periods.
          </p>
        </Section>

        <Section title="Your rights">
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>
              <strong className="font-medium">See your data:</strong> the dashboard shows your study
              time and tracked sites.{diagnosisOpen ? ` ${diagnosis.seeData}` : null}
            </li>
            <li>
              <strong className="font-medium">Get a copy or correct it:</strong> write to {contact}.
            </li>
            <li>
              <strong className="font-medium">Delete it:</strong> Settings → Delete account{" "}
              {problems
                ? `removes your account and all study data, including problem names, immediately. Turning off ${setting} lets you delete only the problem names. Disconnecting the extension clears your sign-in and study data from your computer.`
                : "removes your account and all study data immediately. Disconnecting the extension clears your sign-in and study data from your computer."}{" "}
              {diagnosis.deleteAccount}
            </li>
          </ul>
        </Section>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Row({ data, children }: { data: string; children: ReactNode }) {
  return (
    <tr>
      <td className="py-2 pr-4">{data}</td>
      <td className="py-2 text-muted-foreground">{children}</td>
    </tr>
  );
}

function NotConfigured({ what }: { what: string }) {
  return (
    <mark className="rounded bg-warning/20 px-1 text-foreground">[{what} not configured]</mark>
  );
}
