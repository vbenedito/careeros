# 06 — Web Dashboard

Status: **Approved (2026-11-04)** · Source: *V0 UI/UX Design and Implementation Brief* · Related ADRs: 0007 (UI stack)

Amended 2026-12-28 (#325): `/api/ai/notice` also takes `DELETE`, the Weekly summary switch off (DGN-36).

Amended 2026-12-28 (#325): the screens of v2.0 are built: final places and texts of DASH-01, DASH-19 and DASH-20; `/diagnosis`, its navigation item and the two Settings cards are behind the release switch `DIAGNOSIS_ENABLED` (DGN-56).

Amended 2026-12-27 (#391, product owner): new route `PUT /api/settings/diagnosis-goal`; DASH-19 shows targets, practised counts and four metrics; DASH-20 routes are named. The route table now names the built routes `/api/settings/leetcode` and `/api/settings/leetcode/import` (it said `/api/leetcode/*`).

Amended 2026-11-11 (#131): §2 route table and sign-in messages, DASH-07 component, error pages, to match `apps/web/app`.

Amended 2026-11-12 (grill E4, H4, H6): DASH-12 re-adding a tracked site at the limit succeeds and database errors are logged; DASH-14 separates a failed deletion from a wrong confirmation.

Amended 2026-11-12 (#68, #70, #76, #78): DASH-02 trigger label before hydration and drawer scroll-lock nonce; DASH-07 first-visit skeleton and UTC hint; DASH-09 chart colour contrast; DASH-11 temporary vs permanent load errors; DASH-14 Settings heading outline and expired session on Delete account.

Amended 2026-11-20 (#242, product owner): DASH-16..18 and the `/api/settings/problems` row apply only while the store has extension 0.3.0 or newer (`EXTENSION_STORE_VERSION`, [PRB-23](../v1/01-problems.md), ENV-05c); otherwise the announcement, the Settings section and the card are not shown and the route answers 404.

Amended 2026-11-27 (#241): DASH-17 reads `get_problem_totals_v2` (DATA-15a); `get_problem_totals` (DATA-15) is dropped.

Amended 2026-11-19 (#233, proposal): DASH-16..18 and the `/api/settings/problems` row: the setting is **Track coding problems** and covers LeetCode and NeetCode (label approved 2026-11-19; other texts pending, [PRB-22](../v1/01-problems.md)); DASH-17 lists problems per site from `get_problem_totals_v2` (DATA-15a). Status of these changes: **Proposed**.

Amended 2026-11-17 (#176): proposed for v1 — DASH-12 limit error with `limit`/`plan` ([ENT](../v1/02-entitlements.md)); LeetCode problems switch, card and one-time announcement (DASH-16..18, [PRB](../v1/01-problems.md)); route `/api/settings/problems`.

Amended 2026-11-28 (#287, PS-c): implemented in `apps/web`: DASH-16 gets the **Problem sites** card in Settings (built-in sites, the user's rules with Remove and the keep or delete history dialog, **Add a problem site** with preview, personal-data warning and confirmation, the extension 0.4.0 note; `components/settings/problem-sites.tsx`, `lib/problems/sites.ts`, routes `POST /api/settings/problem-rules` and `DELETE /api/settings/problem-rules/[id]`) and DASH-17 shows the rows of user rules as the rule's label and the id as it is, shortened in the middle on small screens with the full id in a tooltip (PSR-12..14). All of it, and both routes, apply only while the store has extension 0.4.0 or newer (`EXTENSION_FEATURES.problemRules`, ENV-05c, PSR-21); before that the routes answer 404.

Amended 2026-12-07 (#318): v2.0 navigation and Diagnosis screen ([DGN-45..48](../v2/01-diagnosis.md), [01-design](../v2/01-design.md) S1, S3, S4), proposed until v2.0 gate 5. DASH-01 sidebar adds **Diagnosis**; new routes `/diagnosis` and the LeetCode and summary API routes; new DASH-19 (Diagnosis page) and DASH-20 (LeetCode username card). After sign-in the user still lands on `/dashboard` (Q2). v2.0 needs no extension version gate (no extension change, D11).

Amended 2026-12-08 (#341, RDS-c, [redesign](../redesign/00-redesign.md) §5): the dashboard frame and layout follow RDS-20..25 and the approved mockups (decision R5). What changes: **DASH-01** (collapsible sidebar) becomes the icon rail from 1024 px with the same items and the user menu (no collapsing); **DASH-02** the drawer starts below 1024 px instead of `md`; **DASH-03** the top bar holds the same title, period selector and theme toggle; **DASH-06** (1) Today and (2) the selected period are kept as cells of the Today strip (RDS-21), and (3) "Top platform" is dropped because the approved `Dashboard` mockup (R5) has no such card, while "Time by site" (RDS-23) lists the top domain first with its time and share; **DASH-08** is kept as "Focus time by day" (RDS-22: one bar per day, today in `--primary`) with today's total above its bar and today's split by site under it; **DASH-09** is kept as data (top 5 plus Other, durations, whole percentages) and drawn as the "Time by site" list with bars instead of a donut; **DASH-10** is replaced by RDS-23 (Time by site and Problems side by side from 1024 px); a study calendar (RDS-24) reads `get_daily_totals` over 84 days. No new RPC, migration or setting. DASH-04, 05, 07, 11, 15, 17 and 18 are unchanged (DASH-17 adds only the problem count to the strip). This note does not claim any approval beyond R5.

## 1. Direction

Answers three questions: *how much did I study, how was it spread across days, on which platforms?* Visual language inspired by shadcn/ui dashboard blocks; product-oriented, minimal, light and dark.

## 2. Pages

| Route | Purpose | Auth |
|---|---|---|
| `/` | Landing page (LAND-01); signed-in visitors are redirected to `/dashboard` (LAND-02) | public |
| `/sign-in` | Google / GitHub buttons, one-line product description, link to privacy | public |
| `/auth/sign-in` (POST) | Starts the OAuth redirect for the chosen provider | public |
| `/auth/callback` | OAuth code exchange | public |
| `/auth/sign-out` (POST) | Sign out (this device, or all devices, AUTH-12a) | required |
| `/dashboard` | Metrics (this spec §4) | required |
| `/settings` | Tracked sites, extension connection, account | required |
| `/connect` | Extension connection flow (AUTH §3) with install guidance | required |
| `/privacy` | Privacy policy (spec 07) | public |
| `/api/sites` (POST), `/api/sites/[id]` (DELETE) | Add / remove a tracked site (DASH-12) | required |
| `/api/extension/link` (POST) | Token hash for the extension handoff (AUTH-08) | required |
| `/api/settings/problems` (PUT) | Turn **Track LeetCode problems** (#233, proposed: **Track coding problems**, label approved) on or off (DASH-16; #176, proposed) | required |
| `/diagnosis` | Diagnosis page (DASH-19; #318) | required |
| `/api/settings/leetcode` (PUT, DELETE) | Save the LeetCode username and import, or remove it and its data (DASH-20, DGN-01..03; #318) | required |
| `/api/settings/leetcode/import` (POST) | **Import again** (DGN-04, DGN-05; #318) | required |
| `/api/settings/diagnosis-goal` (PUT) | Set the diagnosis goal (DGN-49; #391) | required |
| `/api/diagnosis/summary` (POST) | Get or write the weekly paragraph (DGN-28..35; #318) | required |
| `/api/ai/notice` (POST, DELETE) | Accept the one-time AI notice (DGN-31; #318); `DELETE` turns the weekly summary off (DGN-36; #325) | required |
| `/api/account/delete` (POST) | Account deletion (DASH-14) | required |
| `/api/client-error` (POST) | Error-page report to the server log (ENV-11) | public |

No other pages or navigation items in v0. *Amended 2026-12-07 (#318):* v2.0 adds `/diagnosis` and its sidebar item. Every new mutating route follows SEC-08 (Origin check and session). The landing page's search files (`/robots.txt`, `/sitemap.xml`, `/opengraph-image`, `/icon.svg`, `/apple-icon.png`) are public too (LAND-07).

- `/sign-in` shows a message for `?error=oauth` (cancelled, or no verified email), `?error=callback` (code exchange failed; also the fallback for unknown values) and `?error=provider` (provider not available). After account deletion it shows `?deleted=1`: "Your account and all of its data were deleted."
- `app/error.tsx` is the friendly fallback for an error in a page ("Something went wrong", **Try again**); `app/global-error.tsx` covers a failure of the root layout itself. Neither shows error details.

## 3. Shell

- **DASH-01** Collapsible sidebar (shadcn `Sidebar`, `collapsible="icon"`). Expanded: logo + "CareerOS", nav item **Dashboard**; bottom: **Settings** and the user menu (avatar, email, Sign out). Collapsed: icons with tooltips. State persisted in a cookie (component default).
  *Amended 2026-12-07 (#318):* the nav items are **Dashboard** and **Diagnosis**, in this order; **Settings** stays at the bottom. The active item has `aria-current="page"`. The Reviews item (v2.1) is not shown.
  *Amended 2026-12-28 (#325):* the rail (from 1024 px) and the drawer list **Dashboard**, **Diagnosis** (lucide `Target`) and **Settings**, in this order; Diagnosis only with `DIAGNOSIS_ENABLED` (DGN-56).
- **DASH-02** Below `md`: sidebar becomes a drawer (`Sheet`) opened from a header button. Its scroll lock's `<style>` carries the CSP nonce (SEC-09). Before hydration the button's accessible name follows the CSS breakpoint ("Open menu" below `md`), so it is never wrong on a phone. Amended 2026-11-12 (#68).
- **DASH-03** Header: page title · period selector · theme toggle (Light / Dark / System via `next-themes`). When the header is too narrow for one row, the period selector moves to a second row; the page never scrolls sideways.

## 4. Dashboard page

**Period**

- **DASH-04** Period modes: **Week** (default, current week) and **Month**, with previous/next arrows and a "Today" shortcut. Next is disabled beyond the current period. Weeks start on **Monday**.
- **DASH-05** The selected period is reflected in the URL (`?view=week&date=2026-11-02`) so it survives reloads and can be shared with oneself.
- *Custom date range is deferred (see §7 deviations).*

**Summary cards** (one row ≥ `lg`, 1–3 columns responsive)

- **DASH-06** (1) **Today** — today's total, always "today" regardless of period. (2) **Selected period** — total for the selected week/month, titled "This week" / "This month" when the period is current, otherwise the period label (e.g. "Oct 2026"). (3) **Top platform** — top domain in the selected period with its time and share; "—" when no data.
- **DASH-07** All aggregations use the viewer's browser IANA time zone, passed to `get_daily_totals` / `get_domain_totals` (DATA-10/11). Server Components cannot see it, so a tiny client component (`components/dashboard/time-zone-sync.tsx`, on the dashboard page) writes it to a `tz` cookie (validated server-side against the IANA list); when the cookie is missing or differs from the browser's zone, it is set and the page refreshes once. On a first visit (no `tz` cookie yet) the dashboard shows its loading skeleton until the refreshed page arrives, so UTC days never flash by; the server also sends the UTC page with the hint, hidden by CSS and revealed after 4 s, so a failed hydration never leaves the skeleton up. When days fall back to UTC (the zone cannot be detected or stored, the cookie holds an invalid zone, or the database does not know it), the page shows a small hint: "Days are shown in UTC because your time zone couldn't be detected." Amended 2026-11-12 (#70).

**Study activity — bar chart** (primary, wider)

- **DASH-08** One bar per day of the period (7 or 28–31), y = hours/minutes, x = weekday (week) or day number (month). Today's bar uses the primary color; others a muted variant. Simple tooltip (date + duration) as provided by the chart component; no drill-down.

**Time by platform — pie chart** (secondary)

- **DASH-09** Donut chart of domain share for the selected period: top 5 domains + "Other" (keeps it readable). Legend lists domain, duration and percentage (percentages sum to 100 after rounding correction). Slice colours (`--chart-1`…`--chart-6`) reach 3:1 against the card in both themes and stay distinct from the status colours (`--success`, `--warning`, `--destructive`); ratios in [docs/design-system.md](../../docs/design-system.md). Amended 2026-11-12 (#76).

**Composition**

- **DASH-10** ≥ `xl`: bar chart `col-span-2`, pie `col-span-1`, side by side. Below: stacked, bar chart first.

**States**

- **DASH-11** Loading skeletons; empty state when the period has no data — includes a "Connect extension" CTA when `STATUS` reports the extension missing or not connected **in this browser** (there is no server-side device registry in v0); on a phone or tablet, where Chrome extensions cannot be installed, it explains instead that tracking runs in Chrome on a computer (no CTA; same for DASH-13 and `/connect`); error state: a temporary failure (no answer, timeout, overload) says so and offers **Try again**; a permanent one (the request is refused or the app and database disagree) says a retry won't help and offers none. Amended 2026-11-12 (#70).

## 5. Settings page

- **DASH-12** **Tracked sites**: list, add (validated/normalized), remove (confirm). Shared with the extension (SYNC-09). Amended 2026-11-12 (grill E4, H4): adding a site that is already tracked succeeds (`200` with the existing site) also when the account is at the limit (DATA-01); an unexpected database error is logged (`logServerError`, code and capped message, no input) before the `500`. Amended 2026-11-17 (#176, proposed): the limit error is `422 {"error":"LIMIT_REACHED","limit":12,"plan":"free"}` and the message uses that number (ENT-08, ENT-09).
- **DASH-13** **Extension**: status via `STATUS` message (Connected as … / Not installed / Not connected), "Connect" (→ `/connect`) and "Disconnect".
- **DASH-14** **Account**: email and provider, Sign out, **Sign out of all devices** (AUTH-12a), **Delete account** (recent sign-in, AUTH-14; typed confirmation, DATA-12; afterwards redirect to `/sign-in?deleted=1`). If the session expired meanwhile, the API still answers `401 NOT_AUTHENTICATED` (AUTH-03) and the page sends the viewer to `/sign-in?next=/settings#delete-account`, never to a JSON page. Headings: `h1` Settings, an `h2` per card styled as a section title, `h3` inside a card (Delete account). Amended 2026-11-12 (#78). Amended 2026-11-12 (grill H6): `/settings?error=delete` means the typed confirmation did not match ("the confirmation didn't match"), `?error=failed` means the server could not delete the account ("We couldn't delete your account right now. Try again in a few minutes."; logged as `account_delete.failed`).

- **DASH-16** *(#176, proposed)* **LeetCode problems** card in Settings: a switch "Track LeetCode problems" (off by default, PRB-01) and one line: "Saves the problem name from LeetCode addresses (like two-sum) with your study time. Nothing else from the address." It saves through `PUT /api/settings/problems` `{ "enabled": boolean, "deleteHistory"?: boolean }` (Origin check and session, SEC-08), which calls `set_problem_tracking` (DATA-17), and says that the extension follows within about 5 minutes (PRB-03). Turning the switch off when the account has stored slugs opens a confirm dialog (PRB-16): heading "Also delete your problem history?", text "Your study time stays. Only the problem names are deleted.", buttons **Turn off and keep history**, **Turn off and delete history** (destructive) and **Cancel** (or Escape; the switch stays on). Without stored slugs, the switch turns off with no dialog. The page learns whether stored slugs exist with an `exists` query on `study_session_problems` under the user's session (owner-only RLS, DATA-16); only that boolean reaches the browser, never a count or a slug. `deleteHistory: true` with `enabled: true` is `400`. When `leetcode.com` is not a tracked site, the card says the feature needs it. *Amended 2026-11-19 (#233, proposal):* the card is **Track coding problems**; the switch label (approved 2026-11-19) and the line, which names LeetCode and NeetCode ("Saves the problem name from LeetCode and NeetCode addresses (like two-sum) with your study time. Nothing else from the address." is the proposed wording, also pending), are the product owner's to approve (PRB-22). The message about tracked sites appears when **neither** `leetcode.com` nor `neetcode.io` is tracked and names both.

## 5a. LeetCode problems on the dashboard *(#176, proposed)*

- **DASH-17** While the setting is on, the dashboard shows a **LeetCode problems** card under the charts for the selected period (PRB-11): a list of name (PRB-12), total time (formatted like the summary cards) and last day studied (e.g. "Tue, Nov 17"), from `get_problem_totals_v2` (DATA-15a; `get_problem_totals`, DATA-15, was removed in #241). Empty state: "No LeetCode problems in this period." (the card title "Coding problems" and its subtitle naming LeetCode and NeetCode, #233) *Amended 2026-11-19 (#233, proposal):* the list comes from `get_problem_totals_v2` (DATA-15a) and every row shows its site next to the name (PRB-11, PRB-19); rows of two sites are never merged. The card title and the empty state name both sites; the wording is pending product-owner approval (PRB-22). While the setting is off, the card is hidden. Same loading and error states as DASH-11.
- **DASH-18** While the setting is off, a one-time **announcement card** at the top of the dashboard: "New: see your time per LeetCode problem." (*#233, proposal:* names LeetCode and NeetCode; wording pending, PRB-22), a **Turn on in Settings** link (to `/settings#problems`) and a **Dismiss** button. Dismissing hides it for good in this browser: a flag in `localStorage`, no cookie, no server record. Reading and writing it are wrapped in `try/catch`; when storage is not available, the card is shown and Dismiss hides it until the page reloads. Turning the setting on hides it too.

## 5b. Diagnosis *(#318, proposed)*

- **DASH-19** **Diagnosis page** (`/diagnosis`): `h1` "Diagnosis", no period selector. Top: the summary numbers and "Profile imported &lt;date&gt;" (DGN-25). Then "This week's summary" (DGN-28..35, including the one-time notice). Then the **Topics** table (DGN-21..26): topic, solved, status, days since practiced with "Not enough data" and the stale note. Under the table, when **Track coding problems** is off, one line says the diagnosis sees more with it on (DGN-27, P6). States per DGN-46. Numbers load like the dashboard (DASH-15, viewer's time zone from DASH-07); the paragraph is fetched after the page renders from `POST /api/diagnosis/summary`. AI text is rendered as text nodes only. *Amended 2026-12-27 (#391, product owner):* each topic also shows its target and practised count (DGN-49, DGN-50); the page shows the four metrics and what is not measured (DGN-51..55), and lets the user change the goal through `PUT /api/settings/diagnosis-goal` `{ "goal": 10..100 }` (Origin check and session, SEC-08). Final places and texts: #325.
  *Amended 2026-12-28 (#325):* built with `h1` "Diagnosis": set-up panel (no username or no import, link to `/settings#leetcode`) or the solved strip; "This week's summary"; "What makes you strong in DSA"; "Topics" (table: Topic, Solved, Practiced, Status, Last practiced; two columns below 768 px). Load error: "Couldn't load your diagnosis", as DASH-11. The goal is changed in Settings (DASH-20), not on this page. With `DIAGNOSIS_ENABLED` off the page answers 404 (DGN-56).
- **DASH-20** **LeetCode username card** in Settings, right after the problem tracking card (design finding 6): field, **Save**, last import time, **Import again** (disabled during the cooldown, with the next allowed time), **Remove** (red text button, then a confirm step that says the imported data and the weekly summary are deleted and study time stays). A **Weekly summary** switch turns the AI paragraph off or on (DGN-36, P8). States and texts per DGN-11 and DGN-47. *Amended 2026-12-27 (#391, product owner):* the card calls `/api/settings/leetcode` and `/api/settings/leetcode/import`; it does not change otherwise.
  *Amended 2026-12-28 (#325):* Settings order: Tracked sites, the problem tracking card, **LeetCode username** (`#leetcode`), **Diagnosis goal** (`#diagnosis-goal`), Problem sites, Extension, Account. **Remove username** opens "Remove your LeetCode username?" and the **Weekly summary** switch is inside the username card (DGN-47). The goal card takes a whole number from 10 to 100, shows the three targets and saves through `PUT /api/settings/diagnosis-goal`. Neither card depends on the extension; both only with `DIAGNOSIS_ENABLED` (DGN-56). A card whose data could not be read says so and the others still work.

## 6. Data loading

- **DASH-15** Server Components fetch with the user's Supabase session (RLS applies); period changes navigate via URL. No client-side data cache library in v0.

## 7. Deviations from the UI brief (for approval)

| Brief | v0 decision | Why |
|---|---|---|
| Card 2 "This week" | "Selected period" total (reads "This week" by default) | With week/month navigation, a fixed "this week" card would contradict the chart beside it when viewing another period. Default view is identical to the brief. |
| Custom date range "if reasonable" | Deferred; week + month navigation only | Needs a range calendar, URL/validation rules and range limits; little value over week/month for v0. |
| Pie chart "if justified" | Kept as donut, top 5 + Other | shadcn charts (Recharts) make it cheap; capping slices keeps it readable. |
| Settings near sidebar bottom | Settings page with 3 sections | Needed for domain management (decision "both") and account deletion (LGPD). |

## 8. Acceptance criteria

1. Default load shows current week; cards, bar chart and pie agree with seeded data in E2E.
2. Navigating weeks/months updates URL and all period-bound widgets; "Today" card is unaffected.
3. Today's bar is highlighted only when today is within the period.
4. Sidebar collapses to icons with tooltips; mobile uses a drawer; no horizontal scroll at 360 px.
5. Light/dark/system theme works without flash on load.
6. Lighthouse accessibility ≥ 90 on the dashboard page.
