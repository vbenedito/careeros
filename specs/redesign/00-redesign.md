# Redesign: landing, dashboard, admin (RDS)

Status: **Approved** (product owner, 2026-12-08: the four decisions of the design direction doc and the mockups) · Issue: #338 · Inputs: [design direction doc](https://claude.ai/artifact/PDxfJmhGtC7A6FpgwAg6UV), [mockups](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ) · Amends: [ADM-04, ADM §4](../v1/03-admin.md), [PST-26, PST-37](../v1/04-posts-pipeline.md), [LAND-03, LAND-06](../landing/00-landing.md) (below) · Related ADR: [0013](../../docs/adr/0013-admin-access.md) (updated in RDS-f)

## 1. Objective

Every CareerOS page gets a new layout, type and set of components, as **one system**: "an instrument panel for interview prep". Each page shows real numbers first and decoration last. The colour tokens stay. The admin page becomes a control room for the posts pipeline, where the product owner can also edit an upcoming post and stop it.

The v2 issues (#319–#327) stay paused until this redesign ships.

### Product-owner decisions (2026-12-08)

| # | Decision |
|---|---|
| R1 | Direction "instrument panel": real numbers first, no glow gradients, no 3D shapes or colour blobs |
| R2 | Landing: the live study-time panel is the hero (references: Lumina, AI Productivity Platform dark hero) |
| R3 | Admin: the posts pipeline first; Engineering, Cost and Docs move to their own tabs (references: Orbit, AEGIS; the posts calendar after "Agentic social media scheduling tool") |
| R4 | Type: self-hosted IBM Plex Sans with tabular figures |
| R5 | The mockups (landing, dashboard, admin Overview, admin Posts; desktop and phone) are approved |
| R6 | The admin may save post edits to `careeros-ops` and add the `hold` label ("yes, approved", chat). This amends ADM-04 and PST-26 (§7) |

### Mockup artboards

Links open one artboard of the [mockup canvas](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ). Mockups use sample data; where a mockup shows data CareerOS does not have, §8 says what is built instead.

| Page | Desktop (1440) | Phone (390) |
|---|---|---|
| Landing | [Landing — desktop](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ#artboard-Main) | [Landing — phone](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ#artboard-LandingMobile) |
| Dashboard | [Dashboard — desktop](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ#artboard-Dashboard) | [Dashboard — phone](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ#artboard-DashboardMobile) |
| Admin Overview | [Admin Overview — desktop](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ#artboard-Admin) | [Admin — phone](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ#artboard-AdminMobile) |
| Admin Posts | [Admin Posts — desktop](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ#artboard-Posts) | [Admin Posts — phone](https://claude.ai/artifact/DVdNsFabPcpaNWj7etGTNZ#artboard-PostsMobile) |

## 2. Constants

| Name | Value | Notes |
|---|---|---|
| `RDS_CHECK_WIDTHS` | 375, 768, 1280 px | Manual checks in every issue (design doc). CI keeps the TEST-01 widths (360, 390, 768, 1024, 1440) |
| `RDS_RAIL_MIN` | 1024 px | From this width the dashboard and admin show the left rail; below it, a top bar |
| `RDS_HEATMAP_WEEKS` | 12 | Study calendar length (84 days, today last) |
| `RDS_FONT` | IBM Plex Sans (SIL OFL 1.1), Latin subset, weights 400, 500, 600 | Self-hosted woff2 in `apps/web/public/fonts/`, with its licence file |
| `OPS_POSTS_WRITE_TOKEN` | server-only variable | Fine-grained token, repository `careeros-ops` only, Contents: read and write, Pull requests: read and write (RDS-51) |

## 3. Shared system (RDS-a)

- **RDS-01** **Tokens.** `packages/shared/theme/tokens.css` keeps every colour value. Indigo (`--primary`) marks only the main action and the one figure that matters on a panel. `--success`, `--warning`, `--destructive` mean status only. No glow gradients, no coloured blobs. Components use token utilities only (`docs/design-system.md`).
- **RDS-02** **Type.** One family, `RDS_FONT`, self-hosted (`font-src 'self'`; no request to a font CDN), `font-display: swap`, with a system fallback stack. Every number that can change (durations, timers, counts, dates in tables) uses tabular figures (`font-variant-numeric: tabular-nums`). Sentence case everywhere; no all-caps labels. Mona Sans is removed from the landing page (LAND-06 amended, §7).
- **RDS-03** **Shape.** Two levels only: page sections with no border, and panels with a 1 px border (`--border`). The hero panel (landing) and the Today strip (dashboard, admin) stand out by size, not by shadow or effects.
- **RDS-04** **Motion.** One moment per page: the counting timer on the landing hero (RDS-11) and a short count-up when a dashboard number changes. Both are off under `prefers-reduced-motion: reduce`. *(Amended 2026-12-09, #358: the landing page gets the motion set of RDS-15; the dashboard and admin keep one moment each.)*
- **RDS-05** **Components** in `apps/web/components/ui`, each with its logic in a pure view-model function and a unit test: side rail (icon + label, active item marked by more than colour), Today strip, big-number stat (label, value, optional sub-line), status word (an icon and a word; never colour alone, ADM-21 rule), lane calendar (one row per network, one column per day), heatmap (days as squares, a legend "Less … More", each square with an accessible name "Tue, Dec 1: 1h 12m"), panel (title, body, empty state, error state with the HTTP status only).
- **RDS-06** **Responsive.** Each page is checked by hand at `RDS_CHECK_WIDTHS` and by CI at the TEST-01 widths (no horizontal scroll, nothing outside the viewport, centred groups centred). Controls are at least 44 px tall up to 768 px. Wide tables scroll inside their own box. Dark and light themes both pass on the dashboard and admin; the landing page is dark only.
- **RDS-07** **Accessibility.** Real buttons, links and form controls with labels; visible focus ring (`--ring`); text contrast at least 4.5:1 (3:1 at 24 px and up) in both themes; charts have a text equivalent (the numbers in words or a table under "Details").

## 4. Landing page (RDS-b)

Mockups: Landing — desktop, Landing — phone. Still static HTML with its own CSP and no JavaScript of its own (LAND-01, LAND-06).

- **RDS-10** **Page order**, top to bottom: floating pill navigation (logo, How it works, Privacy, FAQ, Sign in); hero; proof strip; how it works (three numbered steps); dashboard preview (one wide image of the new dashboard with sample data, three short callouts); the study-hours section (LAND-03, kept for search); privacy (short: what is counted and what is ignored, links to `/privacy`; no "no cookies" claim); FAQ; footer. The belt, the problem section, the bento cards and "the rules in numbers" are removed. This amends the section list of LAND-03 (§7).
- **RDS-11** **Hero.** On a near-black page: a small badge "Study time tracker for interview prep", the `h1` on two lines ("See where your study" / "time really goes", second line brighter), one sentence, the buttons "Get started — it's free" (white pill, → `/sign-in`) and "Add to Chrome" (outlined pill, LAND-05), and the line "Sign in with Google or GitHub. Chrome on desktop." Under it a soft horizon arc of light (one thin line, not a glow blob) and the **live panel** rising from it: site tabs (leetcode.com, neetcode.io, youtube.com), "Counting on leetcode.com", a running timer, Today and This week totals, a small bar per day. The timer counts in CSS only (for example `@property` and `counter`), shows a fixed value under reduced motion, and stops with the "Pause animations" control (LAND-08). The panel is labelled "Sample data" and its totals add up.
- **RDS-12** **Proof strip.** "Counts time on" LeetCode, NeetCode, YouTube, "Any site you add", and "Public code on GitHub" (link to the public repository). Text, not third-party logos. Amended 2026-12-08: the line "Counts time on the sites you add, like LeetCode, NeetCode or YouTube." replaces the four names, and "Open source on GitHub" becomes "Public code on GitHub" (brand rule: the repository has no licence, so the page never says "open source").
- **RDS-13** **Words.** Existing approved copy stays where the section stays (`docs/landing/content.md`). New lines (badge, callouts, privacy section) are checked by the copy review agent (#239). No goal, target or week-over-week claim (LAND-03).
- **RDS-14** **SEO and files** are unchanged: one `h1`, LAND-04, LAND-07, LAND-09.
- **RDS-15** **Landing motion** *(added 2026-12-09, #358; the product owner asked for a less static page; patterns checked against dark product pages on Dribbble, Awwwards, Behance/Contra and SaaSFrame)*. CSS only: the page keeps no JavaScript of its own and its CSP (LAND-01, LAND-06).
  1. **Entrance** on load: the badge, the two `h1` lines, the sentence, the buttons and the sign-in line rise 14 px and fade in, 70 ms apart; the horizon arc widens in; the live panel rises from it; its bars grow from the bottom one after another with a small spring (on load; and where scroll-driven animations exist, bars that start below the fold, as at common laptop heights, grow again as they come into view, reaching full height by the time the chart is fully on screen: the load grow uses `scale` and the scroll grow `transform`, so the two compose; the hero stage and panel clip with `overflow: clip`, because `overflow: hidden` would make the panel the scroll container of that view timeline). The text entrance ends within about 1.2 s.
  2. **Live panel**: the green status dot sends a soft ring every 2.4 s, and a soft light band rises inside today's bar at the same rhythm ("still counting"), next to the running timer (RDS-11). The band is a flat tint, not a gradient or glow.
  3. **Scroll reveal**, only in browsers with scroll-driven animations (`@supports (animation-timeline: view())`): section headings (the study-hours heading too), the three steps, the callouts, the study-hours card and the privacy boxes rise in as they enter the view, side-by-side items a little apart.
  4. **Dashboard preview**: its day bars grow one after another (small spring) and its site bars fill one after another while the preview enters the view.
  5. **Remembered / Measured** (LAND-03 card): the bars change height one after another (0.55 s each, 50 ms apart, small spring) when the visitor switches.
  6. **Hover** (hover devices only): buttons lift 1 px; step cards and privacy boxes tint their border with `--primary`; a bar of the live panel or the dashboard preview brightens and its day label turns `--foreground`.

  Product-owner feedback (2026-12-09, after the first preview): "the bars could be more animated" — hence the spring, the stagger, the light band and the bar hover.

  Rules: keyframes move only `transform` and `opacity`; transitions may also change colour, and 5 changes height because the visitor asked for it; no glow, blur, gradient or parallax (RDS-01); with no animation support, and in print, every element shows its final state; everything is inside `@media (prefers-reduced-motion: no-preference)`; "Pause animations" (WCAG 2.2.2; since #360 a small pause/play icon in the live panel corner, 36 px, 44 px up to 768 px, with "Pause animations" as its accessible name and tooltip) freezes the timer, hides the dot ring and the light band, and shows every other moment in its final state, and unpausing after the entrance has finished does not replay it. Text fades from opacity 0.01, so the headline stays the LCP element. No new dependency.

## 5. User dashboard (RDS-c)

Mockups: Dashboard — desktop, Dashboard — phone. Same data and the same server reads as today (DASH-06..08, DASH-15, DASH-17); no new RPC, migration or setting.

- **RDS-20** **Frame.** From `RDS_RAIL_MIN`: an icon rail on the left with the current DASH-01 items (Dashboard, Settings, user menu; tooltips with the names), and a top bar with the page title, the period selector (DASH-04, DASH-05) and the theme toggle. Below `RDS_RAIL_MIN`: a top bar with the menu button that opens the existing drawer (DASH-02). Settings and Connect use the same frame.
- **RDS-21** **Today strip** at the top: Today (DASH-06 (1)), the selected period total (DASH-06 (2)), problems studied this period (the number of rows of DASH-17; shown only while problem tracking is on), and the extension status in this browser (DASH-13 wording: Connected / Not installed / Not connected).
- **RDS-22** **Focus time by day**, the large chart: one bar per day of the period (DASH-08), today's bar in `--primary` with its total written above it; under the chart, today's split by site from `get_domain_totals` for today ("LeetCode 48m, NeetCode 16m, YouTube 8m", top 3, then "Other").
- **RDS-23** **Time by site** (list; DASH-09 data, the top 5 and "Other", with durations and percentages) and **Problems** (DASH-17 list: name, time, last day) side by side from `RDS_RAIL_MIN`, stacked below. Under Problems, an empty reserved area for the v2.0 diagnosis is **not** drawn; v2.0 adds its panel in this column.
- **RDS-24** **Study calendar**: a heatmap of the last `RDS_HEATMAP_WEEKS` weeks (one square per day, weeks start on Monday, today last) from `get_daily_totals` over 84 days in the browser time zone (DASH-07). Five steps of `--primary` lightness; a day with no time is the empty step. Caption: "Each square is one day. Darker means more study time."
- **RDS-25** **States.** Loading skeletons, empty state and load errors as DASH-11 and the current load-error card; the announcement card of DASH-18 sits above the Today strip.

## 6. Admin (RDS-d, RDS-e, RDS-f)

The guard, 404 and `noindex` of ADM-02 and ADM-03 apply to every new path. GitHub reads keep the cache and budget of ADM-08 and ADM-16.

### 6.1 Layout and Overview (RDS-d)

Mockups: Admin Overview — desktop, Admin — phone.

- **RDS-30** **Tabs as routes**: `/admin` (Overview), `/admin/posts`, `/admin/engineering` (today's Progress, Reviews, Sessions and Skills panels), `/admin/cost` (Cost panel and its chart), `/admin/docs` (Docs panel and the diagram). Same rail and top bar as RDS-20; the rail lists the tabs. The panels keep their data and their "Details" tables (ADM-09..13, ADM-15, ADM-17..20); only their place changes.
- **RDS-31** **Overview**, in this order: (1) **Today**: today's post per network (Instagram, YouTube, TikTok) with time and status word; a published network has "Open the post" (ADM-21 link rules); before the merge, "Veto window open"; a TikTok post that is `published` says "Private, waiting for you" with the line "Open TikTok to make it public" (PST-16; CareerOS cannot see whether it is public yet). No post today: "No post today." (2) **Pipeline, all posts**: a count per effective status (Draft, Scheduled, Queued, Published, Failed, Skipped). (3) **Next 7 days**: lane calendar, one lane per network; a day with no record says so in words ("Sat 12 Dec has no video yet on any network."). (4) **Failures, last 7 days** (date, network, "Failed, HTTP n") and **Workflow health** (ADM-18 rows of the posts workflows). *(2026-12-09, #354: the card keeps the six ADM-18 rows under "Site and code" and adds four rows under "Posts pipeline": publish, auto-merge, daily job (36-hour limit each) and record check (no limit), read from `careeros-ops` with Actions: read on `OPS_LEDGER_TOKEN`, four more cached GETs per `GITHUB_CACHE_S` (ADM-08, ADM-16, ADM-18 amended).)* (5) **Posted videos**: ADM-21 rows, newest first, a link per network. (6) **Performance**: empty state only: "No numbers yet. Views, shares, saves and watch time will come from YouTube, Instagram and TikTok once the import is built." (a later, separate issue; numbers come only from each network's own data, never estimates).
- **RDS-32** **Freshness line** under the title: "GitHub data is up to N minutes old." (N from `GITHUB_CACHE_S`).

### 6.2 Posts tab, read view (RDS-e)

Mockups: Admin Posts — desktop, Admin Posts — phone (the editor in read-only mode).

- **RDS-40** **List** with filters Upcoming (date today or later, not published), Published, Failed, All; one row per post: date and time, title (YouTube title, else slug), effective status per network. Selecting a row opens the post on the right (from `RDS_RAIL_MIN`) or as its own view below it (with a "Back to posts" link).
- **RDS-41** **Sources.** Merged records and state files on `main` (ADM-21), plus **open record PRs** in `OPS_REPO` (title starts with `post:`, changes one file under `posts/`): the record read from the PR head, the PR labels (`hold`), the commit status `posts/check` on the head SHA, whether a marketing review approval exists for that head SHA (PST-37, T13 marker), and when the PR was opened. Reads use `OPS_LEDGER_TOKEN`, which gains **Pull requests: read** and **Commit statuses: read** on `careeros-ops` only (ADM-08 amended, §7; the product owner changes the token in GitHub, read-only stays). **Budget (ADM-16):** the open-PR listing costs 1 request and each record PR 3 (files, statuses, comments) per `GITHUB_CACHE_S`, plus its record read once by blob; at most 10 record PRs are read, newest first, and the others are named as not read. With two or three open PRs a page view adds under 12 requests per 10 minutes. When two open PRs carry the same stem, the newest one is shown.
- **RDS-42** **Post view**: title, stem, format and pillar; the video file name and music line; date and time (São Paulo); per network a tab with on/off, YouTube title, caption with a character count, hashtags, Instagram alt text, the link (read-only); the **pipeline steps** as status words: PR opened, Check (`posts/check`), Marketing review, Auto-merge (time = post time − `AUTO_MERGE_LEAD_H`), Published per network. A held post shows "Stopped (hold)". "Open PR on GitHub" links to the PR (new tab).
- **RDS-43** A post whose PR is merged, or whose record is on `main`, or that is published, is **read-only** with the line "This post is merged. Change it on GitHub." Errors follow ADM-21 ("Posts unavailable (HTTP n)", invalid files named and skipped).

### 6.3 Posts tab, editing and stop (RDS-f)

Mockup: Admin Posts — desktop (Save changes, Stop this post). Built only after this spec is merged and the write token exists (RDS-51).

- **RDS-50** **Editable** while the record PR is open, not held, and the time is before post time − `AUTO_MERGE_LEAD_H`: per network on/off (`ready` ↔ `skipped`; a `draft` network stays as it is), YouTube `title`, `caption`, `hashtags`, Instagram `alt_text`. **Not editable**: date and time (the stem names the release asset, and PST-09 allows a time from 08:00 to 21:00 in 15-minute steps (P15) and the time stays fixed here; to move a post, ask Claude in a session), slug, link (always `buildUtmLink`), video, music, `text_version`, `render`, `ai_label`. Outside the window the editor is read-only and says why ("Edits close at 17:00, 2 hours before the post.").
- **RDS-51** **Write token.** `OPS_POSTS_WRITE_TOKEN` (constants): server-only (never `NEXT_PUBLIC_`, never logged, never in HTML or client bundles; SEC-07), read only inside the two write route handlers, unset → both actions answer "Editing is not set up" and the page stays read-only. Creating it and adding it to Vercel is the product owner's step; the PR that wires it needs his "approved" (PST-32 spirit: a change that holds a write token for the ops repo).
- **RDS-52** **Save changes** (`POST /admin/posts/<stem>/save`): (1) ADM-02 guard on the request (404 otherwise); (2) same-origin check (`Origin` equals the site origin, `Sec-Fetch-Site: same-origin`), JSON body only, size limit 64 KB; (3) the body carries the PR number, the head SHA and the record blob SHA the editor loaded, and only the editable fields; (4) the server reads the PR again and refuses with 409 "This post changed on GitHub. Reload to see the new version." when the head SHA differs, and with 409 when RDS-50's window or state no longer allows edits; (5) it builds the new record from the PR head's record plus the edited fields, validates it with `PostRecordSchema` and `validateRecord` (without the asset checks), and answers 422 with the failure names when it fails; (6) it commits the one file to the PR head branch with the Contents API (`sha` = the loaded blob SHA), message `post: edit <stem> from admin`. Nothing is written to `main`; no comment is posted (a comment by this login could look like a review approval, T13).
- **RDS-53** **After a save** the PR has a new head SHA, so the render job and `posts/check` run again (PST-09) and the earlier marketing review approval no longer counts (PST-37). The pipeline steps show "Marketing review: needed again". The page says: "Saved. The checks and a new marketing review run before the merge at 17:00." (PST-37 amended, §7: the 17:05 operator task runs the review when the head has none.)
- **RDS-54** **Stop this post** (`POST /admin/posts/<stem>/hold`): same guard, origin and freshness checks; a confirm step ("Stop this post? Nothing goes out on any network. To undo, remove the label on GitHub."); then it adds the label `hold` to the record PR (open or merged), PST-36. Allowed until the post is published on every network. Removing `hold` stays on GitHub.
- **RDS-55** **Log.** Each write (save or hold, success or failure) writes one server log line: action, stem, PR number, result (ok or the HTTP status), new commit SHA when there is one. Never the token, the request body, captions or any user email (AGENTS.md §3). The commit and the label event in GitHub are the durable record.
- **RDS-56** **Budget.** A save costs at most 6 GitHub requests and a hold 3; reads stay under ADM-16. No new table, no paid service, no new runtime dependency.

## 7. Amendments to approved specs

These lines are added to the specs named, in this PR:

- **ADM-04** (`specs/v1/03-admin.md`): the admin pages only read, **except** the two post actions of RDS-52 and RDS-54 (save edits to an open record PR, add `hold`), with their own token (RDS-51). No other write to the database, GitHub or Vercel. ADM §4: "editing anything from the page" becomes "editing anything from the page except posts (RDS-50..54)". ADM-08: the read token also gets Pull requests: read and Commit statuses: read on `careeros-ops` (RDS-41).
- **PST-26** (`specs/v1/04-posts-pipeline.md`): `/admin` reads records, state files and open record PRs; it may also commit edits to an open record PR's branch and add `hold` (RDS-50..56). It never writes to `main`, never merges, never comments.
- **PST-37**: when a record PR's head SHA has no approval because of an admin edit, the 17:05 operator task (scheduled Claude task) runs the marketing review for that head before it starts the auto-merge. HIGH or MEDIUM findings still mean no approval, so the post does not merge.
- **LAND-03** section list and **LAND-06** fonts: as RDS-10 and RDS-02 (built in RDS-b).

## 8. Where the build differs from the mockups

| Mockup | Built | Why |
|---|---|---|
| Landing hero "1h 12m of 2h goal" | "1h 12m" | No goals in the product (LAND-03) |
| Dashboard bars split by site per day | One bar per day; today's split by site written under the chart | The data per day and site needs a new RPC; not in this redesign |
| Dashboard "Problems solved this week 14", Easy / Medium / Hard, "Last solved … in 18 min" | Problems studied (count), time per problem, last day | CareerOS stores time per problem, not solves or difficulty (v2.0 adds those) |
| Dashboard "Tracking: On, leetcode.com" | Extension status in this browser (DASH-13 words) | The dashboard cannot see the live site |
| Dashboard "Space kept for v2.0" box | Nothing drawn | v2.0 adds its own panel |
| Posts editor: date and time fields | Shown read-only | RDS-50 |
| Posts editor: Save changes and Stop this post in the post's title row | Above the network tabs, in the editor column | The two buttons live in the one client component that holds the edits (tech lead, #344); the title row stays server-rendered |
| Posts editor: Stop this post on a merged post shows its state | The button stays until every network is out; a second Stop is harmless (`hold` is added once) | The page reads labels of open PRs only (RDS-41 budget); the merged PR is found when Stop is pressed (RDS-54) |

## 9. Out of scope

New data (per-day-per-site totals, solves, difficulty), the Performance import (separate, later issue), removing `hold` from the admin, moving a post to another date from the admin, editing a merged record, the extension popup, a light theme for the landing page.

## 10. Manual test steps (every issue)

Local (README "Local development"): Docker Desktop running, `pnpm install`, `pnpm db:start`, `pnpm setup:env`, then `pnpm --filter @careeros/web dev` and open `http://localhost:3000`. Landing without a backend: `pnpm test:responsive` also writes screenshots to `responsive-screenshots/`. Dashboard: sign in locally and track some time with the development build of the extension (README), or use the E2E seed. Admin with sample GitHub data: add your local user id to `admins` in local Studio (`http://127.0.0.1:54323`), pick any test value `T`, start the stub `OPS_LEDGER_TOKEN=T node scripts/ci/github-stub.ts 4010`, and run the dashboard with `CI=true OPS_GITHUB_API_STUB=http://127.0.0.1:4010 OPS_LEDGER_TOKEN=T`, as `scripts/ci/integration.sh` does. Then, in Chrome DevTools device mode, check `RDS_CHECK_WIDTHS` (375, 768, 1280) in dark and light: no sideways scroll, nothing cut off, buttons at least 44 px tall up to 768. Production: the Vercel preview link on the PR, then the live site after merge.

## 11. Acceptance criteria

1. `pnpm lint`, `typecheck`, `test`, `check:spec-trace` and TEST-01 pass; the PR links the CI screenshot artifacts.
2. Each page matches its mockup artboard except the rows of §8.
3. No raw colours outside `tokens.css`; no font request leaves the site (landing CSP unchanged except the font file).
4. Admin: a fixture with an open record PR, a merged record and a published post gives the right list, steps and read-only states (RDS-40..43).
5. Admin editing (RDS-f): with a stubbed GitHub, a save with a stale head SHA answers 409 and writes nothing; an invalid caption answers 422; a valid save commits one file to the PR branch and nothing else; a non-admin gets 404; the token is absent from HTML, client bundles and logs (test on the built output, as ADM acceptance 4).

## 12. Issues

| Issue | Work | Area | Model · review | Order |
|---|---|---|---|---|
| RDS-a (#339) | Shared components and IBM Plex Sans (RDS-01..07) | `apps/web/components/ui`, `apps/web/public/fonts`, `apps/web/app/globals.css`, `docs/design-system.md` | Sonnet · Sonnet (UI, TEST-01 screenshots) | First |
| RDS-b (#340) | Landing page (RDS-10..14) | `apps/web/lib/landing/` | Sonnet · Sonnet, copy review agent | After a |
| RDS-c (#341) | Dashboard (RDS-20..25) | `apps/web/app/(app)`, `apps/web/components/dashboard`, `apps/web/components/app` | Sonnet · Sonnet | After a; may run beside b |
| RDS-d (#342) | Admin layout, tabs and Overview (RDS-30..32) | `apps/web/app/admin`, `apps/web/lib/admin` | Sonnet · Sonnet | After a and c (shares the frame) |
| RDS-e (#343) | Admin Posts tab, read view (RDS-40..43), CI stub with open PRs | `apps/web/app/admin/posts`, `apps/web/lib/admin`, `scripts/ci/github-stub.ts` | Sonnet · Sonnet | After d |
| RDS-f (#344) | Admin Posts editing and stop (RDS-50..56), ADR-0013 update, 17:05 task update | `apps/web/app/admin/posts`, `apps/web/lib/admin`, `docs/adr/` | Sonnet · **Opus deep review** (write token, auth) · product owner "approved" | After e, after this spec is merged and the token exists |
| later | Import video performance into the Performance zone | — | — | Separate, after the redesign |
