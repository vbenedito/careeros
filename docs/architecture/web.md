# Web app design

Type: living · Owner: tech lead · Last reviewed: 2026-12-29

Low-level design of `apps/web`: the Next.js dashboard and the public landing page, deployed on Vercel. Rules are in [AUTH](../../specs/v0/02-auth.md), [DASH](../../specs/v0/06-dashboard.md), [SEC](../../specs/v0/07-security-privacy.md) and [LAND](../../specs/landing/00-landing.md). The big picture is in the [overview](overview.md).

The browser never calls Supabase. Every Supabase call runs on the server with the user's cookie session or, for the few calls listed under [Data access](#data-access), the secret key.

## Route map

| Route | Kind | Access | What it does | Specs |
|---|---|---|---|---|
| `/` | Route handler `app/route.ts` (static) | Public; signed-in visitors are redirected to `/dashboard` | Landing page HTML with its own CSP | LAND-01, 02, 06 |
| `/dashboard` | Server Component `app/(app)/dashboard` | Session | Today strip, daily bar chart, time-by-site list, study calendar for `?view=week|month&date=` | DASH-04..11, 15 |
| `/diagnosis` | Server Component `app/(app)/diagnosis` (`force-dynamic`) | Session; 404 unless `DIAGNOSIS_ENABLED` | Solved counts, weekly paragraph (asked by the browser after the page shows), four metrics, topic table | DASH-19, DGN-46, DGN-56 |
| `/settings` | Server Component `app/(app)/settings` | Session | Tracked sites, extension status, account; with `DIAGNOSIS_ENABLED` the LeetCode username and diagnosis goal cards | DASH-12..14, DASH-20 |
| `/connect` | Server Component + client `connect-extension.tsx` | Session | Connects the extension (PING → link → CONNECT) | AUTH-06..09 |
| `/sign-in` | Page | Public; signed-in → `/dashboard` | Google and GitHub buttons | AUTH-01 |
| `/privacy` | Page (`force-dynamic`) | Public | Privacy notice: contact from `PRIVACY_*` env, problem texts by `EXTENSION_STORE_VERSION`, diagnosis texts always (`lib/diagnosis/privacy.ts`), with a "not open yet" line while `DIAGNOSIS_ENABLED` is off | SEC-13, DGN-44, DGN-56 |
| `/admin`, `/admin/posts`, `/admin/engineering`, `/admin/cost`, `/admin/docs` | Server Components `app/admin` (layout guard, `force-dynamic`) | Signed in **and** a row in `admins`; everyone else gets the 404 page, never a redirect | Tabs as routes (RDS-30): Overview (today, pipeline counts, next 7 days, failures, workflow health, posted videos), Posts (list and post view with the pipeline steps of open record PRs, RDS-40..43), Engineering (progress, reviews, sessions, skills), Cost, Docs, with folded Details, from the private ledger and GitHub; read-only except the two post actions below (RDS-50..56), `noindex`, not in the sitemap, linked from nowhere | ADM-02..20, RDS-30..32, RDS-40..43, [ADR-0013](../adr/0013-admin-access.md) |
| `POST /auth/sign-in` | Route handler | Public, same origin | Starts OAuth PKCE; GitHub asks for `user:email` | AUTH-01, 05 |
| `GET /auth/callback` | Route handler | Public | Exchanges the code for cookies; `next` via `safeNextPath` | AUTH-01..03 |
| `POST /auth/sign-out` | Route handler | Same origin | `scope=local`, or `global` for all devices | AUTH-04, 12a |
| `POST /api/extension/link` | Route handler | Session, same origin | Single-use token hash; 5/min quota; secret key | AUTH-08, 09 |
| `POST /api/sites` | Route handler | Session, same origin | Adds a tracked site (normalized); duplicate = success; at the limit `422 {error, limit, plan}` read from the database error's `details` (`parseLimitErrorDetails`) | DASH-12, DATA-01, ENT-08 |
| `DELETE /api/sites/[id]` | Route handler | Session, same origin | Removes a tracked site | DASH-12 |
| `PUT /api/settings/problems` | Route handler | Session, same origin | Turns **Track coding problems** (**Track LeetCode problems** while the store has only 0.3.0) on or off (404 until the store extension is 0.3.0 or newer, PRB-23); `deleteHistory` only with `enabled: false`; calls `set_problem_tracking` | DASH-16, PRB-16, DATA-17 |
| `POST /api/settings/problem-rules` | Route handler | Session, same origin | Adds a problem rule (`domain`, `prefix`, `kind: id`, `label`, `confirmedProblemId: true`) through `add_problem_rule`; the example URL is never part of the body and nothing from the body is logged (PSR-11); cap `422 LIMIT_REACHED` with the limit from the error, duplicate `409`, other refusals `400` with the database's code; `404` until the store has extension 0.4.0 | DASH-16, PSR-11..16, PSR-25 |
| `DELETE /api/settings/problem-rules/[id]` | Route handler | Session, same origin | Removes a rule through `remove_problem_rule`; body `{ deleteHistory }` keeps or deletes the stored ids of its domain (study time stays); `404` for a rule that is not the caller's or already removed, and until the store has 0.4.0 | DASH-16, PSR-13, PSR-22 |
| `PUT /api/settings/leetcode` | Route handler | Session, same origin | Body `{ username }`: saves it (`save_leetcode_username`), then imports. `200 { saved: true, import }` whenever it was saved; `400 INVALID_REQUEST`, `401`, `403`, `500 INTERNAL` otherwise. The same username again changes nothing and still tries an import (the cooldown decides) | DGN-01, 03..05, DATA-20 |
| `DELETE /api/settings/leetcode` | Route handler | Session, same origin | `remove_leetcode_username` → `200 { removed: true }`, also with the import off | DGN-03 |
| `PUT /api/settings/diagnosis-goal` | Route handler | Session, same origin | Body `{ goal }`, 10–100: `set_diagnosis_goal` → `200 { goal }`; `400 INVALID_REQUEST` otherwise. No extension gate | DGN-49, DATA-13 |
| `POST /api/settings/leetcode/import` | Route handler | Session, same origin | **Import again**, no body → `200 { import }`. Refusals are `200` too: the browser needs the typed outcome and its time | DGN-04..06 |
| `POST /api/diagnosis/summary` | Route handler, `maxDuration` 60 s | Session, same origin | No body. Returns the week's AI paragraph or writes it: `200 WeeklySummaryReply` for every outcome, see [Diagnosis](#diagnosis). Time zone from the `tz` cookie | DGN-28..35, DATA-22 |
| `POST /api/ai/notice` | Route handler | Session, same origin | Body `{ feature: "weekly_summary", provider }`, the provider the notice named (DGN-57): `accept_ai_notice` → `200 { accepted: true }`; `400 INVALID_REQUEST`; `404` while `DIAGNOSIS_ENABLED` is off (DGN-56). Sends nothing to the AI provider | DGN-31, DATA-23 |
| `DELETE /api/ai/notice` | Route handler | Session, same origin | Body `{ feature: "weekly_summary" }`: `turn_off_weekly_summary` → `200 { accepted: false }`; `400 INVALID_REQUEST` | DGN-36, DATA-23 |
| `POST /admin/posts/<stem>/save`, `POST /admin/posts/<stem>/hold` | Route handlers `app/admin/posts/[stem]/*/route.ts`, sent with `fetch` by the post editor (the only admin client component) | Admin (404 otherwise), same origin and `Sec-Fetch-Site: same-origin`, JSON ≤ 64 KB | Save: one commit of the record file to the open record PR's branch; Stop: the label `hold` on the record PR. `OPS_POSTS_WRITE_TOKEN`, uncached re-read first (409 when stale), 422 when the record fails `validateRecord`; one log line each | RDS-50..56, [ADR-0013](../adr/0013-admin-access.md) |
| `POST /api/account/delete` | Route handler (form, sent with `fetch` by Settings) | Session, same origin, sign-in < 10 min | `admin.deleteUser`, clears cookies; Settings follows its redirect, or goes to sign-in on the proxy's 401 (#78) | DASH-14, AUTH-13, 14 |
| `/robots.txt`, `/sitemap.xml` | `app/robots.ts`, `app/sitemap.ts` | Public | Disallow `/api/`, `/auth/`; sitemap lists `/` and `/privacy` | LAND-07 |
| `/opengraph-image`, `/icon.svg`, `/apple-icon.png`, `/fonts/*` | Generated image, static files | Public | Share image, favicon (logo mark), Apple touch icon, self-hosted fonts | LAND-04, 07 |

Public paths are listed in `lib/auth/routes.ts` (`PUBLIC_PATHS`, `PUBLIC_EXACT_PATHS`). App pages carry `noindex` (`app/layout.tsx`).

## Request pipeline (`proxy.ts`)

The proxy runs on every request except `_next/static`, `_next/image` and `favicon.ico`. Prefetch requests are not excluded.

```mermaid
flowchart TD
  R["Request"] --> N["Create nonce and app CSP"]
  N --> C["Supabase server client:<br/>getClaims() verifies the JWT, refreshes cookies"]
  C --> Q{"Signed in?"}
  Q -- "no, /api/*" --> A401["401 NOT_AUTHENTICATED"]
  Q -- "no, not public and not /admin" --> RS["Redirect to /sign-in?next=…<br/>(307 for GET/HEAD, 303 otherwise)"]
  Q -- "yes, /sign-in" --> RD["Redirect to /dashboard"]
  Q -- "yes, /" --> RD2["Redirect to /dashboard + query"]
  Q -- "otherwise" --> NX["Continue: x-nonce + CSP<br/>forwarded to Server Components"]
  A401 --> H["Copy refreshed cookies and<br/>no-cache headers to the response"]
  RS --> H
  RD --> H
  RD2 --> H
  NX --> H
  H --> L{"Signed-out request for /?"}
  L -- "yes" --> LC["Keep the landing CSP<br/>set by app/route.ts"]
  L -- "no" --> AC["Set the app CSP"]
```

Redirect targets use `SITE_URL`, never the `Host` header (SEC-08).

## Security policies

`next.config.ts` adds the static headers to every response: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` that denies camera, microphone, geolocation and payment, `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy: same-origin`, and HSTS in production over https (SEC-09).

| Directive | App pages (`lib/security/headers.ts`) | Landing `/` (`lib/landing/csp.ts`) |
|---|---|---|
| `default-src` | `'self'` | `'none'` |
| `script-src` | `'self' 'nonce-…' 'strict-dynamic'` (+ `'unsafe-eval'` in dev); covers the analytics script, inserted by a nonce'd bundle | `'none'`; with analytics: `<site>/_vercel/insights/script.js` only |
| `style-src` | `'self' 'nonce-…'` (`'unsafe-inline'` in dev); Radix's scroll-lock `<style>` gets the nonce through `get-nonce`, set by `ThemeProvider` (#68) | `'sha256-…'` of the one inline `<style>` |
| `style-src-attr` | `'unsafe-inline'` | `'unsafe-inline'` |
| `img-src` | `'self' blob: data:` | `'self' data:` |
| `font-src` | `'self'` | `'self'` |
| `connect-src` | `'self'` (includes `/_vercel/insights/*`) | (default `'none'`); with analytics: `<site>/_vercel/insights/` |
| `object-src` | `'none'` | (default `'none'`) |
| `base-uri` | `'self'` | `'none'` |
| `form-action` | `'self'`, the Supabase origin, Google, GitHub | `'none'` |
| `frame-ancestors` | `'none'` | `'none'` |
| `upgrade-insecure-requests` | when `SITE_URL` is https | when the site is https |
| Rendering | Per request (nonce) | Built once (`force-static`) |

Why two policies: [ADR-0009](../adr/0009-landing-route-and-rendering.md). "With analytics" means Vercel Web Analytics is enabled, which happens only on production deployments on Vercel (`isAnalyticsEnabled()` in `lib/analytics/config.ts`, SEC-15, [ADR-0010](../adr/0010-web-analytics.md)); the app CSP is the same either way. Mutating routes also check `Origin` against `SITE_URL` (`lib/security/origin.ts`, SEC-08); session cookies are `HttpOnly`, `SameSite=Lax`, `Secure` on https (`lib/supabase/cookies.ts`, AUTH-02).

## Data access

| Client | File | Key | Used by |
|---|---|---|---|
| Server client (per request) | `lib/supabase/server.ts` | Publishable key + user cookies | Server Components and route handlers; RLS applies |
| Proxy client | `proxy.ts` | Publishable key + request cookies | Session refresh only |
| Admin guard | `lib/admin/guard.ts` (`server-only`) | Publishable key + user cookies | `/admin` layout and page: `getClaims()`, then the user's own `admins` row (RLS); no secret key |
| Admin client | `lib/supabase/admin.ts` (`server-only`) | `SUPABASE_SECRET_KEY` | `/api/extension/link` (`generateLink`), `/api/account/delete` (`deleteUser`), `lib/llm/store.ts` (`ai_calls`), `lib/leetcode/import.ts` (`begin_`, `finish_` and `fail_leetcode_import`), `lib/diagnosis/weekly-summary.ts` (`begin_`, `check_`, `finish_`, `fail_` and `release_weekly_summary`) |

| Call | From | Database object |
|---|---|---|
| `get_daily_totals` (period and today), `get_domain_totals` | `lib/dashboard/data.ts` | RPCs, `security invoker` |
| `tracked_domains` select | `/settings` | Table, RLS |
| `account_settings` (select own row; none = off), `study_session_problems` (`exists` query, only the boolean reaches the browser), `get_problem_totals_v2` (one row per site and slug, PRB-19; `get_problem_totals` stays in the database but is no longer called), `set_problem_tracking` | `lib/problems/data.ts`, `/api/settings/problems` | Table reads under RLS, RPCs (`get_problem_totals` invoker, `set_problem_tracking` definer), DATA-13..17 |
| `problem_rules` (select own active rows under RLS; the list), `study_session_problems` (`exists` per rule domain: only the boolean reaches the browser), `add_problem_rule`, `remove_problem_rule` (definer RPCs; clients have no write grant) | `lib/problems/data.ts` (`loadProblemSiteRules`), `/api/settings/problem-rules` | PSR-13, PSR-16, PSR-22 |
| `tracked_domains` insert / delete | `/api/sites`, `/api/sites/[id]` | Table, RLS, 12-site trigger |
| `save_leetcode_username`, `remove_leetcode_username` (user session), `get_catalog_topics` for the slugs of one import (user session; a `POST`, so no slug is in a URL), `begin_`, `finish_`, `fail_leetcode_import` (secret key, the session's user id) | `/api/settings/leetcode*`, `lib/leetcode/import.ts` | RPCs (DATA-19..21) |
| `problem_catalog` (slug and topics), `account_settings` (the goal), `leetcode_profiles` (counts and import time, not the username), `leetcode_topic_counts` (selects), `get_problem_last_days` | `lib/diagnosis/load.ts` | Tables and invoker RPC, RLS (DATA-13, DATA-19..21, DATA-25) |
| `ai_notices`, `diagnosis_summaries` selects (user session); `begin_`, `check_`, `finish_`, `fail_`, `release_weekly_summary` (secret key, the session's user id) | `lib/diagnosis/weekly-summary.ts` | Tables, RLS; RPCs (DATA-22, DATA-23) |
| `accept_ai_notice`, `turn_off_weekly_summary` | `/api/ai/notice` | RPC, `security definer` (DATA-23) |
| `consume_extension_link_quota` | `/api/extension/link` | RPC, `security definer` |
| `admins` select (own row) | `lib/admin/guard.ts` | Table, RLS (ADM-01, ADM-02) |
| `auth.getClaims()` | Proxy, pages | Verifies the JWT locally |
| `auth.getUser()` | Link route, account deletion | Confirms the session still exists on the server |

The viewer's time zone comes from the `tz` cookie set by `TimeZoneGate` (`components/dashboard/time-zone-sync.tsx`), which on a first visit keeps the page behind the loading skeleton until the refreshed, zone-aware render arrives (the UTC page is sent too and revealed by CSS after 4 s, so a failed hydration never leaves the skeleton up) and shows `UtcHint` when days fall back to UTC (#70); the zone is validated (`lib/dashboard/time-zone.ts`) and checked again by the database (DASH-07, DATA-10). Pure view logic lives in `lib/dashboard/*`, `lib/settings/*` and `lib/problems/*` (problem list, switch decisions, announcement flag; the name comes from `problemName` in `packages/shared`, PRB-12).

Browser-side code talks to the extension through `lib/extension/messenger.ts` (2 s timeout, 15 s for `DISCONNECT`) and reads replies with `lib/extension/protocol.ts`, which also detects an outdated extension or another account (AUTH-07a/07b). Browser calls to the app's own API go through `lib/http/request.ts`, which validates every body with Zod.

## LLM stack

`lib/llm/` (`server-only`, [ADR-0016](../adr/0016-llm-stack.md), DGN-37..43) is the only code that calls an AI provider. Only route handlers import it (a test checks this); `POST /api/diagnosis/summary` is the one that does.

| File | Role |
|---|---|
| `generate.ts` | `generate(task, input, deps)`: the gates in order (`AI_ENABLED`, a known `AI_MODEL`, a valid `AI_MONTHLY_SPEND_CAP_USD`, month cost below the cap, the key of the model's provider), input check, the caller's optional `beforeCall`, one call with a timeout and no retry, output check, one metadata record. Returns the output with its token usage and the model, or a reason; never throws |
| `tasks.ts`, `prompts/` | Per task: fixed system prompt, input and output schemas (`packages/shared`), max output tokens, timeout |
| [`lib/ai-models.ts`](../../apps/web/lib/ai-models.ts) (outside the folder, pure) | The list that `AI_MODEL` picks from: model id, provider, price (DGN-57). The privacy page and the build check read it too |
| `spend.ts` | Cost of the current month (UTC) from the recorded tokens; unknown cost = no call |
| `anthropic.ts`, `openai.ts` | One adapter per provider: plain `fetch` to the Messages API or the Responses API, no tools, redirects refused, error bodies dropped |
| `store.ts` | `databaseLlmCallStore()`: the store on `ai_calls` (DATA-24), with the secret key. A failed read or write rejects with a fixed text |
| `types.ts` | The provider and store interfaces. The store is injected |

User data goes only into one marked JSON block of the user message, with `<` and `>` escaped so it cannot close the block (DGN-39). Logs hold a code and an HTTP status only. What the cap does not guarantee is in the ADR update of 2026-12-26.

## LeetCode import

`lib/leetcode/` (`server-only`, [DGN](../../specs/v2/01-diagnosis.md) §4.1) is the only code that calls LeetCode, and only on a user action.

| File | Role |
|---|---|
| `client.ts` | At most two anonymous `POST`s to the GraphQL address: counts, then the last 20 accepted slugs and times (only if the user exists). Username as a variable; no cookies, retry or followed redirect; 5 s per call including the body; body capped at 256 KiB |
| `topics.ts` | Pure: the replies and the catalog rows of those slugs → counts and, per tag, the latest known date. No problem slug leaves it |
| `import.ts` | `importLeetCodeProfile(userId, …)`: kill switch, `begin`, the calls, `finish` or `fail`. Any failure after `begin` frees the slot. Never throws |

| Outcome (`import.status`) | When |
|---|---|
| `imported` | The counts were stored |
| `not_found` | `matchedUser` is null |
| `unavailable` | Block (403, 429, redirect, or a body that is not JSON: every import pauses 24 h), pause, timeout, invalid reply or a server failure; also when the username changed during the import |
| `busy` | Another import holds the one slot; not counted |
| `cooldown`, `attempts` | Refused until `nextAllowedAt` |
| `turned_off` | `LEETCODE_IMPORT_ENABLED` is not `true` |
| `no_username` | Nothing saved to import |

Logs hold a code and an HTTP status only: never the username, a number, a reply or a database message (DGN-43). A block is logged once, by the request that hit it.

## Diagnosis

`lib/diagnosis/` (`server-only`, [DGN](../../specs/v2/01-diagnosis.md) §4.3, §4.4).

| File | Role |
|---|---|
| `load.ts` | `loadDiagnosis(session, timeZone)`: reads the catalog, the goal, the import and the tracked days with the user's session and runs `diagnose` (`packages/shared`). The 21 topics are a constant there, so it works with an empty catalog, but then no date is known (the import needs the catalog for its dates too). The API returns at most 1,000 rows, so lists are read in pages with a fixed order until a short page (at most 20 pages). One failed read fails the whole diagnosis. Same failure reasons as `loadDashboard` |
| `view.ts`, `summary-view.ts`, `time.ts` | Pure view-models and texts of the page (DGN-46..55). `loadDiagnosis` also returns the goal and `hasUsername`, never the username |
| `privacy.ts` | Pure: what `/privacy` says about the import, the goal and the weekly summary (SEC-13). Change it in the same PR as any change to what is stored or sent |
| `weekly-summary.ts` | `weeklySummary(userId, …)`: the steps below. The provider call is passed in by the route. Never throws |

**Release switch (DGN-56).** `diagnosisEnabled()` (`lib/env.ts`, read per request) gates the navigation item (the `(app)` layout passes it to `AppSidebar`), `/diagnosis`, the two Settings cards and their reads (`lib/leetcode/settings-data.ts`), and the `PUT`/`POST` routes above (`404 NOT_FOUND`, checked first). The `DELETE` routes are not gated. For `/diagnosis` the proxy also rewrites a signed-in request to a path no route has, because the page's `notFound()` would answer 200 once `loading.tsx` has started streaming. `scripts/ci/integration.sh` runs a third server with the switch off.

**Screens.** `components/diagnosis/` shows the view-models. `WeeklySummary` (client) asks `POST /api/diagnosis/summary` once per view; on a first visit it waits for `useTimeZoneSettled()`, so the hidden UTC page asks nothing. The Settings cards are `components/settings/leetcode-username.tsx` (texts in `lib/leetcode/card.ts`) and `diagnosis-goal.tsx` (`lib/settings/goal.ts`).

Steps of `POST /api/diagnosis/summary`: a stored paragraph younger than 7 days, with the notice accepted, is returned (also while AI is off); with `AI_ENABLED` off the answer is `unavailable` and nothing is written; `begin_weekly_summary` takes the user's [claim](database.md#weekly-summary-data-22); the numbers are read; `generate`, which runs `beforeCall` right before the provider call; `finish_weekly_summary`, tried twice because the call is paid. `beforeCall` asks `check_weekly_summary` whether the notice, the username and the import are unchanged (if not: `release_weekly_summary`, no call, no wait), then checks that at most 30 s have passed since the request arrived, so that the 20 s call and what follows it fit in the 60 s of the route (if not: a failed try with no call). A failure after `begin` calls `fail_weekly_summary`, also at most twice. Only a stored paragraph is returned.

| `status` | When |
|---|---|
| `ready` | `paragraph` and `createdAt` of the stored paragraph |
| `notice` | The notice is not accepted |
| `not_due` | One was written less than 7 days ago and is not stored any more; `nextAt` says when the next one is due |
| `no_data` | No topic has a status or a date; no call was made |
| `busy` | Another view is writing it |
| `unavailable` | AI off, cap reached, any failure, the 60 minutes after one, too little time left for the call, or the username, import or notice changed during the try |

## Error handling and logging

| Layer | Behavior |
|---|---|
| Dashboard data | `loadDashboard` returns `invalid-time-zone` (retried in UTC), `temporary` or `permanent` (`lib/dashboard/load-error.ts`); the error state offers **Try again** only for `temporary` (DASH-11, #70) |
| Route handlers | Reply `{ error: CODE }` with `Cache-Control: no-store` (`lib/http/json.ts`), e.g. `FORBIDDEN`, `NOT_AUTHENTICATED`, `INVALID_DOMAIN`, `LIMIT_REACHED`, `RATE_LIMITED`, `INTERNAL` (logged first for `/api/sites`). Form routes redirect back with `?error=` (`/settings`: `delete` wrong confirmation, `failed` server error, `reauth`) |
| Server logs | `logServerError(event, fields)` (`lib/log.ts`): one JSON line in Vercel runtime logs with code, status and a capped message; never emails, tokens, cookies, URLs or user input (ENV-11, SEC-06) |
| Pages | `app/error.tsx` and `app/global-error.tsx` show a friendly fallback and report the error class name and digest (never the message) through `lib/report-client-error.ts` to `POST /api/client-error` (public, same-origin, ≤ 512 bytes, schema-checked, 30/min per instance), which logs one coarse line; `instrumentation.ts` `onRequestError` logs route pattern, class name and digest for server errors (`lib/error-report.ts`). Same CSP: `connect-src 'self'`. No error-tracking vendor; read these lines in Vercel runtime logs (ENV-11, grill H1). `app/not-found.tsx` for unknown routes |
| Configuration | `lib/env.ts` fails fast on a missing variable; `lib/env.ts` also reads `EXTENSION_STORE_VERSION` on every call (`extensionFeatureLive()`, ENV-05c, PRB-23: the dashboard, Settings and `/api/settings/problems` hide problem tracking until the store has 0.3.0, and the NeetCode copy (`problemTrackingNeetCode`, 0.3.1: label "Track coding problems", card "Coding problems" with the site on each row, the any-problem-site check, privacy page and landing FAQ 1) appears only from 0.3.1, from the one pure function `lib/problems/copy.ts`; from 0.4.0 (`problemRules`, PSR-21) Settings also shows the **Problem sites** card (`components/settings/problem-sites.tsx`; view-model, API contract and all its texts in `lib/problems/sites.ts`; the pasted example address is parsed in the page by `proposeProblemRule` and never sent, PSR-11), the dashboard rows of user rules read label + id (`lib/problems/list.ts`, PSR-14), the privacy page adds the section for the sites you add and landing FAQ 1 names them (PSR-18, SEC-13); before 0.4.0 the two routes answer 404 and every text reads as before; at 0.3.0 every text reads as before; an invalid value counts as missing; the landing page reads it at build time, the privacy page per request); `next.config.ts` fails a `VERCEL_ENV=production` build on a malformed `EXTENSION_STORE_VERSION` and on missing or wrong `SITE_URL`, `NEXT_PUBLIC_EXTENSION_ID`, `NEXT_PUBLIC_SUPABASE_*`, `EXTENSION_INSTALL_URL` or `PRIVACY_*` values (`lib/env-check.ts`, ENV-05b, SEC-13) |

## Landing page rendering

`app/route.ts` is a `force-static` GET handler. It calls `renderLanding()` (`lib/landing/page.ts`), which returns one HTML document with inline CSS and no JavaScript of its own (when analytics is enabled at build time, one `<script defer src="/_vercel/insights/script.js">`); interactions are native checkboxes and radios (LAND-08). The copy is in `lib/landing/content.ts` (LAND-03), links in `lib/landing/links.ts` (`EXTENSION_INSTALL_URL`, LAND-05), and the CSP hash is computed from the same CSS string (`lib/landing/csp.ts`). The origin comes from `buildSiteUrl()` (`SITE_URL`, then `VERCEL_PROJECT_PRODUCTION_URL`, then localhost), which is never used for security decisions.

## Web analytics

Vercel Web Analytics (SEC-15, [ADR-0010](../adr/0010-web-analytics.md)), only when `isAnalyticsEnabled()` (`VERCEL=1` and `VERCEL_ENV=production`):

| Pages | How | Privacy filter |
|---|---|---|
| App pages (root layout: sign-in, privacy, dashboard) | `components/app/web-analytics.tsx` renders `<Analytics />` from `@vercel/analytics/next`, which inserts `/_vercel/insights/script.js`; it renders nothing on `/connect`, `/settings` and `/auth/*` (`isAnalyticsExcludedPath`, S2); links to those routes are plain `<a>` full loads, never `next/link` | `beforeSend` = `filterAnalyticsEvent` (`lib/analytics/before-send.ts`): drops `/auth/*`, `/connect` and `/settings`, keeps only `view` and `utm_*` query parameters, drops fragments |
| Landing `/` | `renderLanding({ analytics: true })` adds the script tag; `buildLandingCsp(…, site)` allows it | None (no script of our own); the proxy redirects a signed-out `/?…` to `/` keeping only `utm_*` (`lib/landing/clean-url.ts`, 307), so the beacon sees clean URLs (S1); only `/` |

`/_vercel` is a public path (`lib/auth/routes.ts`), so page views of signed-out visitors are never redirected to sign-in should the proxy see them. The extension has no analytics.

## Admin page (`/admin`)

[ADR-0013](../adr/0013-admin-access.md), [spec ADM](../../specs/v1/03-admin.md). The proxy does not redirect `/admin` (`isAdminPath`); `app/admin/layout.tsx` calls `requireAdmin()` and every tab page (`app/admin/**/page.tsx`) calls it again before it reads anything, because a layout does not hold back its page's data loading (the call is memoized per request). It ends in `notFound()` for a signed-out visitor, a user without an `admins` row and any error. Next.js renders that 404 as an error shell that shows `app/not-found.tsx` on the client, while a path that matches no route is prerendered; the two are the same page for a visitor, and a signed-out request cannot be told from a signed-in non-admin one.

The ledger is read by `lib/admin/ledger.ts` through `lib/admin/github.ts` (plain `fetch`, `server-only`): the tree listing is cached `GITHUB_CACHE_S` (600 s), each file is fetched by blob SHA and cached with no expiry, and `OPS_LEDGER_TOKEN` (read only in `lib/env.ts`) appears only in the `Authorization` header. Files are validated with `LedgerSessionSchema` (`packages/shared/src/ledger.ts`, strict); an invalid file is listed by name and skipped. The panels' props are plain view-model values from the pure functions in `lib/admin/` (`sessions-view`, `cost-view`, `daily-view`, `skills-view`, `health-view`, `progress-view`, ...). Each tab loads only the sources it shows (ADM-16): Overview the post files, the open record PRs and the workflow runs, Engineering the ledger and the repository, Cost and Docs the ledger, Posts the post files and the open record PRs. The open record PRs (`lib/admin/record-prs.ts`, RDS-41: title `post:`, one file under `posts/`) cost four cached GETs per PR (files, the record at the head SHA, `posts/check`, comments) after one listing; the approval rule is the auto-merge workflow's (`isApprovalComment` in `packages/shared/src/posts.ts`). The Posts tab is server-rendered with filters and selection as links (`?show=&post=&net=`, validated in `lib/admin/posts-tab-view.ts`). While a post's record PR is open, not held and before post time − 2 h, the network fields are the client component `app/admin/post-editor.tsx` (RDS-50): it imports only types from `lib/admin`, keeps every network's edits in local state, and posts only the changed fields with the PR number, head SHA and blob SHA the page loaded. The two route handlers call `handleWrite` (`lib/admin/post-write.ts`, dependencies injected by `post-write-deps.ts` so the tests run against a fake GitHub); `OPS_POSTS_WRITE_TOKEN` is read only there, never by the pages. After a write the cached PR reads are expired (`revalidateTag`). The CI stub (`scripts/ci/github-stub.ts`) answers the two writes and keeps them in memory. Each card fails on its own (ADM-17): the ledger (cost, skills, reviews, sessions, docs), the public repository's issues and PRs (`lib/admin/repo.ts`, progress) and the last completed run of ten workflows (`lib/admin/workflows.ts`, health: six of the public repository and four posts workflows of `careeros-ops`, eleven cached GETs per `GITHUB_CACHE_S`; a 403 with the token falls back to an unauthenticated read for the public repository only; only `status`, `conclusion` and `updated_at` are kept). Charts are hand-written inline SVG in server components (`app/admin/charts.tsx`: `viewBox`, width 100%, token colours, labels as HTML text); Details are native `<details>`, closed by default, so no client JavaScript is used.

## Configuration

Environment variables and their rules: ENV-05b in [specs/v0/09-environments.md](../../specs/v0/09-environments.md); template `apps/web/.env.example`.
