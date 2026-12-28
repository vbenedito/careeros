/**
 * TEST-01 (#142): layout of the dashboard's pages at every width in real Chromium — privacy and
 * sign-in signed out; dashboard (week and month, light and dark, with sample data: Today strip,
 * focus chart, time by site, study calendar of 84 squares; rail from 1024 px, top bar below,
 * RDS-20..25) and settings signed in; the mobile drawer closed and open at 390 px; for an account with problem tracking on, the dashboard's
 * coding problems card (PRB-11, DASH-17) and Settings' "Also delete your problem history?" dialog
 * (PRB-16, DASH-16); the five /admin tabs for an admin account (#232, #252, #342, RDS-30..32, ADM-09..20), in light and dark, closed
 * and with every <details> opened in the browser, with the GitHub reads answered by
 * scripts/ci/github-stub.ts (invented sessions, issues, PRs and workflow runs), so the cards,
 * charts, tables and the diagram render; the Diagnosis page (DASH-19, DGN-48) with and without data,
 * in light and dark, and Settings' LeetCode and goal cards with the remove dialog (DASH-20). Full-page screenshots go to responsive-screenshots/.
 */
import { randomUUID } from "node:crypto";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  clearOfMidnight,
  createOAuthUser,
  dashboardSession,
  env,
  MIDNIGHT_MARGIN_MS,
  sql,
} from "../../../web/tests/integration/helpers";
import { assertResponsive, saveScreenshot, WIDTHS } from "../support/responsive";

const DASHBOARD_URL = env("DASHBOARD_URL");

/** Monday of the current UTC week, as YYYY-MM-DD. */
function mondayUtc(): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** PRB-05 maximum: 100 characters, no hyphen, so the name cannot wrap at a break point. */
const LONG_SLUG = "a".repeat(100);
/** Problems seeded for the tracking-on account: [slug, minutes], all on this week's Monday. */
const PROBLEMS: ReadonlyArray<readonly [string, number]> = [
  [LONG_SLUG, 25],
  ["longest-substring-without-repeating-characters", 20],
  ["median-of-two-sorted-arrays", 15],
  ["two-sum", 10],
  ["3sum", 5],
];

const PAGES = [
  { name: "privacy", path: "/privacy", signedIn: false },
  { name: "sign-in", path: "/sign-in", signedIn: false },
  { name: "settings", path: "/settings", signedIn: true },
] as const;

/** RDS-20..25: the redesigned dashboard, week and month, in both themes. */
const DASHBOARDS = [
  { name: "dashboard-week", path: "/dashboard?view=week" },
  { name: "dashboard-month", path: "/dashboard?view=month" },
] as const;
/** RDS_RAIL_MIN (spec redesign §2): the rail from this width, the top bar with the drawer below. */
const RAIL_MIN = 1024;

describe("app pages responsive layout (TEST-01)", () => {
  let browser: Browser;
  type Cookies = Array<{ name: string; value: string }>;
  let cookies: Cookies;
  /** Session of the account with problem tracking on and stored problems (PRB-11, PRB-16). */
  let problemCookies: Cookies;
  /** Session of an account with a row in `admins` (ADM-01), for /admin (#232). */
  let adminCookies: Cookies;
  const contexts: BrowserContext[] = [];
  const stamp = Date.now();
  const email = `e2e-responsive-${stamp}@example.test`;
  const problemsEmail = `e2e-responsive-problems-${stamp}@example.test`;
  const adminEmail = `e2e-responsive-admin-${stamp}@example.test`;

  const open = async (
    path: string,
    width: number,
    signedIn: boolean,
    jar: Cookies = cookies,
    colorScheme: "light" | "dark" = "light",
  ): Promise<Page> => {
    const context = await browser.newContext({
      viewport: { width, height: 800 },
      deviceScaleFactor: 1,
      timezoneId: "UTC",
      colorScheme,
    });
    contexts.push(context);
    if (signedIn) {
      await context.addCookies([
        ...jar.map((c) => ({ ...c, url: DASHBOARD_URL })),
        { name: "tz", value: "UTC", url: DASHBOARD_URL },
      ]);
    }
    const page = await context.newPage();
    await page.goto(`${DASHBOARD_URL}${path}`, { waitUntil: "networkidle" });
    expect(new URL(page.url()).pathname).toBe(path.split("?")[0]);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    return page;
  };

  beforeAll(async () => {
    // #82: the sample data is "this week" on the server; don't seed it just before Monday.
    await clearOfMidnight();
    const userId = createOAuthUser(email);
    // Sample data: several days and sites this week, so both charts and the legend render.
    const monday = mondayUtc();
    const sites = ["leetcode.com", "neetcode.io", "docs.python.org"];
    for (const [i, domain] of sites.entries()) {
      sql(`insert into public.tracked_domains (user_id, domain) values ('${userId}', '${domain}');
           insert into public.study_sessions (id, user_id, device_id, domain, started_at, ended_at)
           values (gen_random_uuid(), '${userId}', gen_random_uuid(), '${domain}',
                   '${monday}T12:00:00Z'::timestamptz,
                   '${monday}T12:00:00Z'::timestamptz + interval '${10 + i * 8} minutes')`);
    }
    // Second account: problem tracking on (clients can't write it, so seed it as postgres), with
    // problems on leetcode.com this week, one of them with the longest slug PRB-05 allows.
    const problemsUserId = createOAuthUser(problemsEmail);
    sql(`insert into public.tracked_domains (user_id, domain)
         values ('${problemsUserId}', 'leetcode.com');
         insert into public.account_settings (user_id, track_problems)
         values ('${problemsUserId}', true)`);
    for (const [slug, minutes] of PROBLEMS) {
      const id = randomUUID();
      sql(`insert into public.study_sessions (id, user_id, device_id, domain, started_at, ended_at)
           values ('${id}', '${problemsUserId}', gen_random_uuid(), 'leetcode.com',
                   '${monday}T12:00:00Z'::timestamptz,
                   '${monday}T12:00:00Z'::timestamptz + interval '${minutes} minutes');
           insert into public.study_session_problems (session_id, user_id, domain, problem_slug)
           values ('${id}', '${problemsUserId}', 'leetcode.com', '${slug}')`);
    }
    // Third account: an admin, seeded like the owner does it, by hand with SQL (ADM-01).
    const adminId = createOAuthUser(adminEmail);
    sql(`insert into public.admins (user_id) values ('${adminId}')`);
    browser = await chromium.launch({ channel: "chromium", headless: true });
    ({ cookies } = await dashboardSession(email));
    ({ cookies: problemCookies } = await dashboardSession(problemsEmail));
    ({ cookies: adminCookies } = await dashboardSession(adminEmail));
  }, MIDNIGHT_MARGIN_MS + 60_000);

  afterAll(async () => {
    for (const c of contexts) await c.close();
    await browser?.close();
  });

  for (const { name, path, signedIn } of PAGES) {
    for (const width of WIDTHS) {
      it(`TEST-01 ${name} at ${width}px: no overflow, touch targets`, async () => {
        const page = await open(path, width, signedIn);
        await saveScreenshot(page, `${name}-${width}`);
        await assertResponsive(page, { label: name });
      });
    }
  }

  for (const { name, path } of DASHBOARDS) {
    for (const scheme of ["light", "dark"] as const) {
      for (const width of WIDTHS) {
        it(`TEST-01 RDS-20..24 ${name} ${scheme} at ${width}px: new layout, no overflow, touch targets`, async () => {
          const page = await open(path, width, true, cookies, scheme);
          // RDS-21: the Today strip with the numbers; RDS-22: the large chart.
          await page.getByTestId("card-today-value").waitFor();
          await page.getByTestId("card-period-value").waitFor();
          await page.getByTestId("focus-panel").waitFor();
          await page.getByTestId("site-time").waitFor();
          // RDS-24: 84 named squares, today's last.
          const squares = page.getByRole("img", {
            name: /^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}: /,
          });
          expect(await squares.count()).toBe(84);
          // RDS-20: the rail from RAIL_MIN, the menu button and drawer below it.
          const rail = page.getByRole("navigation", { name: "Main navigation" });
          const menu = page.getByRole("button", { name: "Open menu" });
          expect(await rail.isVisible()).toBe(width >= RAIL_MIN);
          expect(await menu.isVisible()).toBe(width < RAIL_MIN);
          await expect
            .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
            .toBe(scheme === "dark");
          await saveScreenshot(page, `${name}-${scheme}-${width}`);
          await assertResponsive(page, {
            label: `${name} (${scheme})`,
            touchTargets: ["summary", "nav[aria-label=Period] a"],
          });
        });
      }
    }
  }

  for (const width of WIDTHS) {
    it(`TEST-01 PRB-11 DASH-17 problems card at ${width}px: no overflow, touch targets`, async () => {
      const page = await open("/dashboard?view=week", width, true, problemCookies);
      const card = page.getByTestId("problems-card");
      await card.waitFor();
      // Every seeded problem is listed, the 100-character one with its full name (PRB-12).
      expect(await page.getByTestId("problems-list").locator("li").count()).toBe(PROBLEMS.length);
      await expect.poll(() => card.getByText(`A${"a".repeat(99)}`).count()).toBe(1);
      await saveScreenshot(page, `dashboard-problems-${width}`);
      await assertResponsive(page, { label: "dashboard with problems card" });
    });

    it(`TEST-01 PRB-16 DASH-16 history dialog at ${width}px: no overflow, touch targets`, async () => {
      const page = await open("/settings", width, true, problemCookies);
      const toggle = page.getByRole("switch", { name: "Track coding problems" });
      const dialog = page.getByRole("dialog", { name: "Also delete your problem history?" });
      expect(await toggle.getAttribute("aria-checked")).toBe("true");
      // Stored problems exist, so turning the switch off asks first. A click before React has
      // hydrated does nothing, so click again until the dialog is up.
      await expect
        .poll(
          async () => {
            if (!(await dialog.isVisible())) await toggle.click();
            return dialog.isVisible();
          },
          { timeout: 15_000 },
        )
        .toBe(true);
      for (const name of ["Turn off and keep history", "Turn off and delete history", "Cancel"]) {
        expect(await dialog.getByRole("button", { name }).isVisible()).toBe(true);
      }
      await saveScreenshot(page, `settings-problems-dialog-${width}`);
      await assertResponsive(page, { label: "settings, history dialog open" });
    });
  }

  /** The São Paulo date `offset` days from now, as the stub dates its open record PRs. */
  function spDay(offset: number): string {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(Date.now() + offset * 86_400_000));
  }

  /**
   * RDS-30: each admin tab at every width, in both themes. `details` is the least number of Details blocks the tab has.
   */
  const ADMIN_TABS = [
    {
      name: "overview",
      path: "/admin",
      headings: ["Today", "Pipeline, all posts", "Next 7 days", "Production health", "Performance"],
      details: 2,
    },
    { name: "posts", path: "/admin/posts", headings: ["Posts"], details: 0 },
    // RDS-40, RDS-42: a post view from the stub (a merged post on main, `?post=<stem>`). Below
    // RAIL_MIN the list is hidden and the post is its own view, so no list heading is awaited.
    {
      name: "posts-view",
      path: "/admin/posts?show=all&post=2030-01-02-fixture-live",
      headings: ["Fixture live post"],
      details: 0,
    },
    // RDS-50: the editor of an open record PR (the stub's PR 8101, three days ahead), with Save
    // changes, Stop this post and the form fields; CI sets OPS_POSTS_WRITE_TOKEN.
    {
      name: "posts-edit",
      path: `/admin/posts?show=upcoming&post=${spDay(3)}-fixture-open-pr`,
      headings: ["Fixture open PR post"],
      details: 0,
    },
    {
      name: "engineering",
      path: "/admin/engineering",
      headings: ["v1 progress", "Skills used", "Reviews", "Sessions"],
      details: 3,
    },
    { name: "cost", path: "/admin/cost", headings: ["Agent cost"], details: 1 },
    {
      name: "docs",
      path: "/admin/docs",
      headings: ["Docs Claude sees", "How it connects"],
      details: 1,
    },
  ] as const;

  for (const scheme of ["light", "dark"] as const) {
    for (const width of WIDTHS) {
      for (const tab of ADMIN_TABS) {
        // Closed (the page as it loads) and with every <details> opened in the browser: the page has
        // no query flag for that (ADM-20.6). The stub (github-stub.ts) fills every chart, gives the
        // health card a mix of statuses and the Overview a post today, so the zones render with
        // data, not as errors.
        for (const details of ["closed", "open"] as const) {
          it(`TEST-01 RDS-30 ADM-17 ADM-20 /admin ${tab.name} ${scheme} at ${width}px, Details ${details}: no overflow, touch targets`, async () => {
            const page = await open(tab.path, width, true, adminCookies, scheme);
            for (const heading of tab.headings)
              await page.getByRole("heading", { name: heading }).first().waitFor();
            expect(await page.getByText("unavailable").count()).toBe(0);
            // RDS-32: the freshness line under the title.
            await page.getByText("GitHub data is up to 10 minutes old.").waitFor();
            // RDS-30: the rail from RAIL_MIN lists the tabs with the current one marked; below it the
            // top bar has the menu button.
            const rail = page.getByRole("navigation", { name: "Main navigation" });
            expect(await rail.isVisible()).toBe(width >= RAIL_MIN);
            expect(await page.getByRole("button", { name: "Open menu" }).isVisible()).toBe(
              width < RAIL_MIN,
            );
            if (width >= RAIL_MIN) {
              expect(await rail.locator("a[aria-current=page]").count()).toBe(1);
            } else {
              // Below RAIL_MIN the rail is hidden and the drawer is not in the DOM until opened:
              // the current tab is marked inside the drawer.
              await page.getByRole("button", { name: "Open menu" }).click();
              const drawer = page.getByRole("dialog", { name: "Main navigation" });
              await expect.poll(() => drawer.isVisible()).toBe(true);
              expect(await drawer.locator("a[aria-current=page]").count()).toBe(1);
              await page.keyboard.press("Escape");
              await expect.poll(() => drawer.count()).toBe(0);
            }
            const total = await page.locator("details").count();
            expect(total).toBeGreaterThanOrEqual(tab.details);
            if (tab.name === "overview") {
              // RDS-31: the lane calendar is a table with a lane per network; a dated post of the
              // stub is in Today or Next 7 days; the Performance zone is its empty state.
              await page.getByRole("table", { name: /^Next 7 days/ }).waitFor();
              await page.getByText("No numbers yet.").waitFor();
              // ADM-18: the stub's six workflows give every status but Unknown.
              for (const word of ["Passing", "Stale", "Failing", "Cancelled", "No run yet"])
                await page.getByText(word, { exact: true }).first().waitFor();
              await page.getByText("last good backup 3 days ago").waitFor();
            }
            if (tab.name === "posts-edit") {
              // RDS-50: the editor controls are visible and the network switch keeps the form.
              await page.getByRole("button", { name: "Save changes" }).waitFor();
              await page.getByRole("button", { name: "Stop this post" }).waitFor();
              await page.getByRole("button", { name: "YouTube", exact: true }).click();
              await page.getByLabel("Title").waitFor();
            }
            if (tab.name === "cost") {
              // ADM-20.4: each chart has an aria-label.
              expect(await page.locator("[role=img][aria-label]").count()).toBeGreaterThanOrEqual(
                1,
              );
            }
            // ADM-20.5: Details are closed by default and every summary is at least 44 px high.
            expect(await page.locator("details[open]").count()).toBe(0);
            const heights = await page
              .locator("details > summary")
              .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
            for (const h of heights) expect(h).toBeGreaterThanOrEqual(43.5);
            if (details === "open") {
              await page.evaluate(() => {
                for (const d of document.querySelectorAll("details")) d.open = true;
              });
              expect(await page.locator("details[open]").count()).toBe(total);
              // The tables inside are now rendered, with the stub's sessions.
              if (tab.name === "engineering")
                await page.getByText("Second fixture session").first().waitFor();
            }
            // ADM-08: the server read the ledger with the token; it must not be in the page.
            const canary = process.env.OPS_LEDGER_TOKEN;
            if (canary) expect(await page.content()).not.toContain(canary);
            // The theme class is applied by next-themes after load: wait for it, then measure.
            await expect
              .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
              .toBe(scheme === "dark");
            await saveScreenshot(page, `admin-${tab.name}-${scheme}-${width}-details-${details}`);
            await assertResponsive(page, {
              label: `admin ${tab.name} (${scheme}, ${details})`,
              touchTargets: ["summary", "a[target=_blank]"],
            });
          });
        }
      }
    }
  }

  /**
   * DASH-19, DASH-20, DGN-48: an account with an imported profile and tracked problems. The catalog
   * rows are removed afterwards: other suites expect the catalog empty.
   */
  describe("diagnosis", () => {
    const diagnosisEmail = `e2e-responsive-diagnosis-${stamp}@example.test`;
    let diagnosisCookies: Cookies;
    const CATALOG = ["e2e-diag-two-sum", "e2e-diag-graph"];

    beforeAll(async () => {
      const id = createOAuthUser(diagnosisEmail);
      sql(`insert into public.problem_catalog (frontend_id, slug, difficulty, topic_slugs, paid)
           values (900001, '${CATALOG[0]}', 'Easy', '{array,hash-table}', false),
                  (900002, '${CATALOG[1]}', 'Medium', '{graph,breadth-first-search}', false);
           insert into public.leetcode_profiles
             (user_id, username, solved_easy, solved_medium, solved_hard, solved_all, imported_at)
           values ('${id}', '${"a".repeat(30)}', 1234, 2345, 345, 3924, now());
           insert into public.leetcode_topic_counts (user_id, topic_slug, solved, last_accepted_at)
           values ('${id}', 'array', 1400, now()),
                  ('${id}', 'dynamic-programming', 15, now() - interval '40 days'),
                  ('${id}', 'graph', 2, null);
           insert into public.account_settings (user_id, track_problems) values ('${id}', true)`);
      for (const slug of CATALOG) {
        const sessionId = randomUUID();
        sql(`insert into public.study_sessions (id, user_id, device_id, domain, started_at, ended_at)
             values ('${sessionId}', '${id}', gen_random_uuid(), 'leetcode.com',
                     now() - interval '1 hour', now() - interval '50 minutes');
             insert into public.study_session_problems (session_id, user_id, domain, problem_slug)
             values ('${sessionId}', '${id}', 'leetcode.com', '${slug}')`);
      }
      ({ cookies: diagnosisCookies } = await dashboardSession(diagnosisEmail));
    });

    afterAll(() => {
      sql(
        `delete from public.problem_catalog where slug in (${CATALOG.map((s) => `'${s}'`).join(",")})`,
      );
    });

    for (const data of [true, false]) {
      for (const scheme of ["light", "dark"] as const) {
        for (const width of WIDTHS) {
          const name = `diagnosis-${data ? "data" : "empty"}-${scheme}`;
          it(`TEST-01 DASH-19 DGN-48 ${name} at ${width}px: no overflow, touch targets`, async () => {
            const jar = data ? diagnosisCookies : cookies;
            const page = await open("/diagnosis", width, true, jar, scheme);
            await page.getByRole("heading", { name: "Topics" }).waitFor();
            const table = page.getByRole("table", { name: /^Topics:/ });
            expect(await table.getByRole("rowheader").count()).toBe(21);
            if (data) await page.getByText("Profile imported").waitFor();
            else await page.getByRole("heading", { name: "Add your LeetCode username" }).waitFor();
            // The summary has answered (AI is off in CI).
            await expect.poll(() => page.getByText("Loading this week's summary…").count()).toBe(0);
            await expect
              .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
              .toBe(scheme === "dark");
            await saveScreenshot(page, `${name}-${width}`);
            await assertResponsive(page, { label: name });
          });
        }
      }
    }

    for (const width of WIDTHS) {
      it(`TEST-01 DASH-20 DGN-03 Settings' Diagnosis cards and remove dialog at ${width}px`, async () => {
        const page = await open("/settings", width, true, diagnosisCookies);
        await page.getByRole("heading", { name: "LeetCode username" }).waitFor();
        await page.getByRole("heading", { name: "Diagnosis goal" }).waitFor();
        await saveScreenshot(page, `settings-diagnosis-${width}`);
        await assertResponsive(page, { label: "settings with the diagnosis cards" });
        const dialog = page.getByRole("dialog", { name: "Remove your LeetCode username?" });
        // A click before React has hydrated does nothing, so click again until the dialog is up.
        await expect
          .poll(
            async () => {
              if (!(await dialog.isVisible())) {
                await page.getByRole("button", { name: "Remove username" }).click();
              }
              return dialog.isVisible();
            },
            { timeout: 15_000 },
          )
          .toBe(true);
        await saveScreenshot(page, `settings-remove-username-dialog-${width}`);
        await assertResponsive(page, { label: "settings, remove username dialog open" });
      });
    }
  });

  for (const scheme of ["light", "dark"] as const) {
    it(`TEST-01 DASH-02 RDS-20 the mobile drawer at 390px, ${scheme}, closed and open`, async () => {
      const page = await open("/dashboard?view=week", 390, true, cookies, scheme);
      const trigger = page.getByRole("button", { name: "Open menu" });
      await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false");
      await assertResponsive(page, { label: `dashboard, drawer closed (${scheme})` });

      await trigger.click();
      const drawer = page.getByRole("dialog", { name: "Main navigation" });
      await expect.poll(() => drawer.isVisible()).toBe(true);
      // Let the slide-in finish before measuring.
      await page.waitForFunction(() =>
        (document.getElementById("mobile-sidebar")?.getAnimations({ subtree: true }) ?? []).every(
          (a) => a.playState !== "running",
        ),
      );
      await saveScreenshot(page, `dashboard-390-drawer-open-${scheme}`);
      await assertResponsive(page, { label: `dashboard, drawer open (${scheme})` });

      await page.keyboard.press("Escape");
      await expect.poll(() => drawer.count()).toBe(0);
    });
  }
});
