# 07 — Security & Privacy

Status: **Approved (2026-11-04)** · Applies to all v0 components.

Amended 2026-12-29 (#399, product owner): SEC-13, the page names the AI provider in use, Anthropic or OpenAI (DGN-57). The data inventory adds the provider of the accepted notice.

Amended 2026-12-29 (#326): SEC-13, the diagnosis text is implemented in `apps/web/app/privacy/page.tsx` (texts in `lib/diagnosis/privacy.ts`).

Amended 2026-12-28 (#325): SEC-08 also covers `DELETE /api/ai/notice`, the Weekly summary switch off (DGN-36).

Amended 2026-12-27 (#391, product owner): SEC-08 also covers `PUT /api/settings/diagnosis-goal`; the data inventory adds the diagnosis goal.

Amended 2026-11-11 (#131): SEC-08 routes and check, SEC-09 headers as implemented.

Amended 2026-11-12 (grill S1, S2): SEC-15 sends clean landing URLs and runs no analytics script on `/connect`, `/settings` or `/auth/*`.

Amended 2026-11-17 (#176): SEC-01 exception for the LeetCode problem slug, only when the account turns it on ([PRB](../v1/01-problems.md), proposed); SEC-13 privacy page covers slugs; data inventory adds the slug and the problem setting.

Amended 2026-11-19 (#233, proposal): SEC-01 exception and the data inventory rows cover the problem slug of **LeetCode and NeetCode** (`PROBLEM_DOMAINS`, [PRB-18](../v1/01-problems.md)); the setting is renamed **Track coding problems** (label approved 2026-11-19, PRB-22); SEC-13 privacy page names both sites. Status of these changes: **Proposed**.

Amended 2026-11-18 (#179): the SEC-01 exception is implemented in the extension, no longer proposed; acceptance 2 is also tested with problem tracking on (only the slug is stored).

Amended 2026-11-11 (#137): SEC-15 allows cookieless first-party page analytics on the website (Vercel Web Analytics, [ADR-0010](../../docs/adr/0010-web-analytics.md)); SEC-09 notes the analytics script needs no app CSP change; data inventory adds page views.

Amended 2026-11-28 (#287, PS-c): SEC-13 implemented in `apps/web/app/privacy/page.tsx` (texts in `lib/problems/sites.ts`): from extension 0.4.0 in the store (`EXTENSION_FEATURES.problemRules`) the privacy page says that the problem id comes from LeetCode, NeetCode and the problem sites the user adds, that the example address is not stored, not sent and not logged, that the rules are account data, and gives the personal-data advice of PSR-18; the landing FAQ 1 names the sites you add. Before 0.4.0 both read as before.

Amended 2026-12-27 (#324): SEC-08 also covers `POST /api/diagnosis/summary` and `POST /api/ai/notice`; the data inventory adds the times of the last weekly summary try.

Amended 2026-12-26 (#322): SEC-08 also covers `PUT` and `DELETE /api/settings/leetcode` and `POST /api/settings/leetcode/import` (DGN-01..05).

Amended 2026-12-07 (#318): v2.0 diagnosis ([DGN](../v2/01-diagnosis.md)), proposed until v2.0 gate 5. The data inventory adds the LeetCode username, the imported counts, the weekly AI paragraph, the AI notice and the AI call metadata. SEC-13 adds the import from the public LeetCode profile, the LLM provider (Anthropic) as a processor and its international transfer. The extension is unchanged (D11): SEC-01 and SEC-03 keep their text.

## 1. Data inventory (exhaustive)

| Data | Where | Why |
|---|---|---|
| Email, provider, auth ids, OAuth profile metadata (name, avatar URL) | Supabase Auth | Account; name/avatar arrive with the sign-in and are not used by CareerOS in v0 |
| Session records incl. IP address and user agent; auth audit log | Supabase Auth (platform) | Security of sign-in; not read by CareerOS code |
| Request logs incl. IP address | Vercel (platform) | Operations; short retention per Vercel plan |
| Page views on the website: page path, referrer, country, device and browser type (no cookies, no user ids) | Vercel Web Analytics | Measuring website traffic (SEC-15) |
| Tracked domains | `tracked_domains` | User's study-site list |
| Intervals: id, device_id, tracked domain, start, end | `study_sessions`, extension storage | The product |
| Problem slug of an interval (e.g. `two-sum`) from LeetCode or NeetCode addresses, only when the account setting is on (PRB, #176; NeetCode #233, proposed) | `study_session_problems` (DATA-16), extension storage | Time per problem |
| Account setting "Track LeetCode problems" (on/off and when it changed; renamed "Track coding problems" by #233, proposed, label approved 2026-11-19) | `account_settings` (DATA-13) | PRB-01 |
| Diagnosis goal: a number from 10 to 100 the user chooses (#391) | `account_settings` (DATA-13) | Topic targets (DGN-49) |
| LeetCode username the user enters (public, not verified) (#318) | `leetcode_profiles` (DATA-20) | Import the public profile (DGN-01) |
| Imported from the public LeetCode profile: solved counts per difficulty and per topic, per topic the date of the latest accepted problem among the last 20, import times (#318). No submission list, titles, slugs, languages or profile fields | `leetcode_profiles`, `leetcode_topic_counts` (DATA-20, DATA-21) | Diagnosis (DGN-10) |
| Import attempts and the last successful import time (times only; kept after the username is removed, until account deletion) (#318) | `private` schema (DATA-20) | Cooldown and attempt limit (DGN-05) |
| Weekly AI paragraph, its model and time (#318) | `diagnosis_summaries` (DATA-22) | Weekly summary cache (DGN-29) |
| Last try to write a weekly paragraph (times only; kept after the switch is off or the username is removed, until account deletion) (#324) | `private` schema (DATA-22) | One paragraph per 7 days, wait after a failure (DGN-30) |
| AI notice accepted, per feature, with the time (#318) and the AI provider it named (#399) | `ai_notices` (DATA-23) | One-time notice (DGN-31) |
| AI call metadata: task, model, token counts, latency, status, time; never the prompt, input or output (#318) | `ai_calls` (DATA-24) | Cost control and spend cap (DGN-41, DGN-42) |
| Extension session tokens | `chrome.storage.local` | Keep the extension connected |
| "Problems announcement dismissed" flag (#176, proposed) | Browser `localStorage` on the dashboard | UI preference: hide the one-time card (DASH-18); never sent to the server |
| Tracking enabled flag, engine state, outbox, today's intervals | `chrome.storage.local` | Operation & offline resilience |

- **SEC-01** Nothing else is collected. Explicitly never: full URLs, paths (except the one below), query strings, page titles, page content, keystrokes, form data, passwords, screenshots, or hosts of non-tracked sites. The extension has **no content scripts**. Of the user record, the extension's stored session keeps only the id, the **email** (shown in the popup and used to warn about a different account) and the token's non-personal fields (`aud`, `role`, `is_anonymous`); the name, avatar and linked identities that come with an OAuth session are stripped before it is written (#113). Tracked-site lists received from the server are validated with the shared domain schema before they are cached or shown. Incognito tabs are never tracked, even if the user allows the extension in incognito. *Exception (#176):* when the account setting **Track LeetCode problems** is on, the extension keeps the problem slug of a `leetcode.com/problems/<slug>/…` path, validated with a strict pattern (PRB-05, PRB-06). No other part of that path, and no path of any other site, is kept. *Amended 2026-11-19 (#233, proposal):* the setting is **Track coding problems** and the exception covers `neetcode.io/problems/<slug>/…` too: the domains are exactly `PROBLEM_DOMAINS` (PRB-18), each matched as the tracked domain itself (TRK-03; `neetcode.io.evil.com` and `notneetcode.io` never match), the slug rule is the same, and no other part of the path and no path of any other site is kept. The slug is read from the URL the extension already reads with `tabs` (ADR-0006): no new permission and no content script.
- **SEC-02** Hostnames of non-tracked tabs are evaluated in memory and discarded immediately; they are never persisted or logged.

## 2. Extension

- **SEC-03** Permissions: `tabs` (read active tab URL to derive hostname and, for the problem domain, the problem slug (PRB-05) — ADR-0006), `idle`, `alarms`, `storage`. No host permissions: the Supabase API is reachable from the service worker via CORS (confirmed in real Chromium by the #12 integration test). No `<all_urls>`, no `scripting`, no `webRequest`.
- **SEC-04** Strict MV3 CSP; no remote code, no `eval`.
- **SEC-05** External messaging limited by AUTH-06/07.
- **SEC-06** Logs never contain tokens, emails or hosts of non-tracked sites. Debug logging is off in production builds.

## 3. Dashboard & backend

- **SEC-07** RLS enabled and forced on every table; covered by pgTAP tests (DATA §5). The Supabase **publishable key** (`sb_publishable_…`, formerly "anon") is public by design; the **secret key** (`sb_secret_…`, formerly "service_role", env `SUPABASE_SECRET_KEY`) is server-only (Vercel env), never shipped to the browser or the extension, and never prefixed `NEXT_PUBLIC_`.
- **SEC-08** Server routes that mutate (`/api/extension/link`, `/api/sites` and `/api/sites/[id]`, `/api/settings/problems` (#176, proposed; turns problem tracking on or off and can delete the problem history, DASH-16), `/api/settings/leetcode` and `/api/settings/leetcode/import` (#322), `/api/diagnosis/summary` and `/api/ai/notice` (#324), `/api/settings/diagnosis-goal` (#391), account deletion, `/auth/sign-in`, `/auth/sign-out`) require a matching `Origin` header (CSRF defense on top of `SameSite=Lax` cookies); all but the sign-in route also require an authenticated session. The check is `isSameOrigin` in `apps/web/lib/security/origin.ts`: the `Origin` header must equal the configured site URL.
- **SEC-09** Security headers (`apps/web/lib/security/headers.ts`):
  - **CSP** with a per-request **nonce**, set in the proxy (`apps/web/proxy.ts`, Next 16; formerly "middleware"). Directives: `default-src 'self'`; `script-src 'self' 'nonce-…' 'strict-dynamic'` (plus `'unsafe-eval'` in dev only); `style-src 'self' 'nonce-…'` (`'unsafe-inline'` in dev only); `style-src-attr 'unsafe-inline'` (style attributes cannot run code); `img-src 'self' blob: data:`; `font-src 'self'`; `connect-src 'self'` (the browser never calls Supabase directly); `object-src 'none'`; `base-uri 'self'`; `form-action 'self'` plus the Supabase origin and `https://accounts.google.com`, `https://github.com` (the sign-in redirect chain); `frame-ancestors 'none'`; `upgrade-insecure-requests` when the site URL is https. The nonce is also passed to `next-themes`' inline script and to `get-nonce` (Radix) — no `unsafe-inline` for scripts.
  - Vercel Web Analytics (SEC-15) needs no addition: the package inserts `/_vercel/insights/script.js` with `document.createElement` from a nonce'd bundle, which `'strict-dynamic'` allows (`'self'` in browsers without it), and sends page views to `/_vercel/insights/*` on this origin (`connect-src 'self'`). Amended 2026-11-11 (#137).
  - The signed-out landing page at `/` does not get this CSP: it sets its own, stricter one (LAND-06).
  - **Static headers** on every response, including API routes (`next.config.ts`): `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`. `X-Powered-By` is off.
  - **HSTS** (`max-age=63072000; includeSubDomains`) only for production builds whose `SITE_URL` is https.
- **SEC-10** All inputs validated with shared Zod schemas at the boundary and again by database constraints.
- **SEC-11** OAuth redirect URLs restricted to the dashboard origins in Supabase Auth settings.
- **SEC-12** Dependencies: lockfile committed; `pnpm audit` (high/critical) and GitHub Dependabot alerts enabled; no dependency added without an issue-level justification.

## 4. Privacy & LGPD

- **SEC-13** `/privacy` explains, in plain language (English; Portuguese version optional): the controller (product owner, contact email); what is collected (table above) and why; legal basis (LGPD art. 7 V — performance of the service the user signed up for); processors and **international transfer** (Supabase region chosen at setup, Vercel, Google/GitHub as identity providers); that data is never sold or shared for marketing; retention (until deletion; the project's encrypted weekly backups are kept 90 days (#31); platform logs per provider retention); data-subject rights (access via the dashboard, export and correction on request by email, deletion via DASH-14). Amended 2026-11-19 (#233, proposal): it names **LeetCode and NeetCode** wherever it says LeetCode here, and the setting by its new name, **Track coding problems**. It says: only the problem slug is kept; the two exact domains (`leetcode.com`, `neetcode.io`, with their `www.` form and subdomains of those tracked domains); lookalike hosts are excluded; the feature is off by default. The exact wording is the product owner's (PRB-22); it is published before extension 0.3.1 is submitted. Amended 2026-11-17 (#176): it also says that, when the user turns on **Track LeetCode problems**, the problem slug from LeetCode addresses (for example `two-sum`) is stored with the time; that the feature is off by default; and that turning it off stops new slugs; and that, when turning it off, the user can choose to delete the whole problem history while keeping all study time (PRB-16), otherwise stored slugs are kept until the account is deleted. It also lists the browser `localStorage` flag that hides the problems announcement card (DASH-18), a UI preference kept only in that browser.
  *Amended 2026-12-07 (#318):* the page also says: (1) when the user saves a LeetCode username, the CareerOS server sends that username to `leetcode.com` to read the public profile, only when the user saves it or presses **Import again**; what is kept (counts per difficulty and topic, one date per topic, the import time) and what is not (the list of submissions, titles, languages, profile details); that anyone could enter any public username; that removing the username deletes the imported data and the weekly summary. (2) **Anthropic** is a processor for the weekly AI summary, with an **international transfer** (country and transfer mechanism from ADR-0016, verification items V3 and V4 of DGN); what is sent (topic numbers only; no email, name or username), only after the user accepts the one-time notice (DGN-31); how long the provider keeps it (V1) and whether it trains on it (V2); that the summary is written by AI and can be wrong. (3) The new rows of the data inventory and that all of them are deleted with the account (DATA-12). The text is checked by the privacy-copy agent and approved by the product owner (#326) before the import or the AI summary is turned on.
  *Amended 2026-12-29 (#326):* implemented; text and transfer basis approved by the product owner on 2026-12-29. The text is on the page for every extension version and whatever `DIAGNOSIS_ENABLED` is, because it must be live first (DGN-56); while that switch is off, the page adds that Diagnosis is not open yet. It also names the diagnosis goal (DGN-49), the use of tracked problems (DGN-23), LeetCode as the receiver of the username, and what stays until the account is deleted (last import time, AI call records). The transfer to Anthropic is based on LGPD article 33, item IX (V3 in ADR-0016), and the page links to Anthropic's own list of sub-processors (V4). The page has one date for all its states.
  *Amended 2026-12-29 (#399):* the page names the AI provider in use (`AI_MODEL`, DGN-57) with that provider's facts from ADR-0016: training, retention, places, its list of sub-processors. For OpenAI it says that CareerOS does not share API data for training, which must be true in the OpenAI account. It also names every provider CareerOS can use, and says that nothing is sent to a provider before the user accepts that provider, and that after a change the earlier one keeps what it received until it deletes it. The basis of the transfer is the same (LGPD article 33, item IX).
- **SEC-14** Account deletion removes all application data from the live database immediately (DATA-12). Disconnecting the extension clears its local data after the unsynced-data confirmation in AUTH-12. When the extension is no longer connected (account deleted, signed out everywhere), **Forget local data** (AUTH-11a) clears what the last account left on that computer.
- **SEC-15** Amended 2026-11-11 (#137). The website (landing `/`, `/privacy`, sign-in, dashboard and settings) may use **cookieless, first-party page analytics** only: Vercel Web Analytics ([ADR-0010](../../docs/adr/0010-web-analytics.md)), served from this origin (`/_vercel/insights/*`), on production deployments on Vercel only (`lib/analytics/config.ts`; never in local development, tests, CI or previews). Collected: page path, referrer, country, device and browser type. Never: cookies, user ids or other personal identifiers, custom events with personal data, other analytics or advertising scripts, any third-party script. On app pages, URLs are filtered before sending (`lib/analytics/before-send.ts`; path decoded, lowercased and repeated slashes collapsed first): page views of `/auth/*` and `/connect` are dropped, and query strings are removed except `view` (dashboard period) and `utm_*`. Amended 2026-11-12 (grill S2): the script is not rendered at all on `/connect`, `/settings` and `/auth/*` (`components/app/web-analytics.tsx`, route-based), and `/settings` page views are dropped by the filter as well. The static landing page `/` has no filter (no JavaScript of its own), so the proxy redirects a signed-out `GET /?…` with any non-`utm_*` parameter to `/` with only the `utm_*` parameters (307), and the beacon only ever sees clean URLs (amended 2026-11-12, grill S1); fragments never reach the server and the landing page only uses in-page anchors. The **extension never sends analytics**. `/privacy` describes the analytics (SEC-13).

## 5. Acceptance criteria

1. Automated test asserts the manifest permission set equals SEC-03 exactly.
2. Automated test asserts persisted extension storage contains no key/value with URL paths or non-tracked hosts after a scripted browsing session.
3. pgTAP cross-user tests pass.
4. Independent security review (grill:security agent) of the auth handoff and RPCs finds no unresolved high-severity issue.
