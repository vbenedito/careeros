# 09 — Environments, Tooling & CI

Status: **Approved (2026-11-04)** · Related ADRs: 0001 (monorepo), 0008 (Docker-based local backend)

Amended 2026-12-29 (#399, product owner): ENV-05b `AI_MODEL` and `OPENAI_API_KEY` (optional, server-only; DGN-37, DGN-57).

Amended 2026-12-29 (#326): ENV-05b, the product owner test exception of `LEETCODE_IMPORT_ENABLED` and `DIAGNOSIS_ENABLED` (DGN-12, DGN-56).

Amended 2026-12-28 (#325): ENV-05b `DIAGNOSIS_ENABLED` (optional, server-only; DGN-56).

Amended 2026-12-27 (#324): `SUPABASE_SECRET_KEY` is also used by the weekly summary.

Amended 2026-12-26 (#322): ENV-05b `LEETCODE_IMPORT_ENABLED` (optional, server-only; DGN-12) and the CI-only `LEETCODE_GRAPHQL_STUB`; `SUPABASE_SECRET_KEY` is also used by the LeetCode import.

Amended 2026-12-26 (#321): ENV-05b `AI_ENABLED`, `AI_MONTHLY_SPEND_CAP_USD` and `ANTHROPIC_API_KEY` (optional, server-only; DGN-37, DGN-40, DGN-41).

Amended 2026-11-20 (#242, product owner): ENV-05c extension feature gate and ENV-05b `EXTENSION_STORE_VERSION` (optional, server-only; PRB-23).

Amended 2026-11-18 (#214): ENV-05b `OPS_LEDGER_TOKEN` (optional, server-only).

Amended 2026-11-11 (#131): repository layout, Node version, environment variables (ENV-05b), CI jobs (ENV-08) and the backup workflow, to match the repository.

Amended 2026-11-12 (#142): ENV-08 runs the responsive layout checks (TEST-01) and uploads their screenshots.

Amended 2026-11-17: ENV-05a — the Chrome Web Store is the only release channel; no more GitHub Releases with unpacked zips (product owner decision).

Amended 2026-11-12 (#157): ENV-08 `checks` runs `pnpm check:spec-trace` (TEST-02).

Amended 2026-11-12 (#147): ENV-08 applies production migrations with the workflow `migrate.yml` instead of from a laptop.

Amended 2026-11-12 (#155, #156): ENV-08 `checks` runs the Markdown link check and the store package check.

Amended 2026-11-12 (grill H3, H1): ENV-05b production build validation; ENV-11 server-log error reports (still no third-party error tracking).

Amended 2026-11-13 (grill T1/T2/T7/H2/H7): ENV-08 `checks` adds `actionlint` and `pnpm audit`, `backend` adds the incremental migration path, `migrate.yml` a read-only post-migration check, `backup.yml` fails on missing configuration; new production checks ENV-12 (smoke), ENV-13 (daily sync health) and ENV-14 (backup freshness). No new vendor: the alert is GitHub's failed-workflow email.

Amended 2026-11-17 (#176): ENV-15 CodeQL code scanning (D26; implemented in #183).

Amended 2026-11-12 (#82): ENV-08 `backend` moves the runner's ephemeral ports above the stack's fixed ports before `supabase start` and retries the start once.

Amended 2026-12-29 (#327): ENV-12 runs after every push to `main` and waits for Vercel's commit status; the `deployment_status` event is no longer used.

## 1. Repository layout

```
careeros/
├─ apps/
│  ├─ extension/          Chrome MV3 extension (Vite + React + Tailwind)
│  │  ├─ src/engine/      pure tracking engine (TRK-16)
│  │  ├─ src/background/  service worker: Chrome adapters, sync, auth
│  │  └─ src/popup/       popup UI
│  └─ web/                Next.js dashboard (App Router, shadcn/ui, Tailwind)
├─ packages/
│  └─ shared/             domain rules, Zod schemas, constants, formatting
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/
│  ├─ seed.sql            local/E2E data only
│  └─ tests/              pgTAP
├─ scripts/
│  ├─ setup-env.ts        writes local env files from `supabase status` (`pnpm setup:env`)
│  ├─ ci/                 integration.sh (CI backend job), incremental-migrations.sh, smoke.ts, health.ts, repository checks
│  └─ ops/                database dump, restore and backup → restore test, read-only health and post-migration SQL
├─ specs/                 SDD specifications
├─ docs/                  index, architecture, ADRs, process, operations, history
├─ spikes/                time-boxed experiments (not part of the product or CI)
├─ .github/workflows/     CI
├─ AGENTS.md
└─ README.md
```

- **ENV-01** Package manager **pnpm** workspaces; no build orchestrator (Turborepo/Nx) in v0 — `pnpm -r` is enough at this size.
- **ENV-02** TypeScript `strict` everywhere, shared base `tsconfig`. Lint/format with **Biome** only (one fast tool instead of ESLint + Prettier), using its `react`, `next` and `test` rule domains; **no ESLint** (decided in #1: Biome 2.6 covers the Next.js rules we need). Markdown is not formatted by Biome.
- **ENV-03** Versions: Node 26 (pinned in `.nvmrc` as `26` and `engines` as `26.x`), pnpm from `packageManager`, latest stable Next.js, React, supabase-js at Gate 3 start, recorded in the README.

## 2. Environments

| Env | Backend | Dashboard | Extension build |
|---|---|---|---|
| **Local** | Supabase CLI stack in **Docker Desktop** (`supabase start`: Postgres, Auth, Studio, Inbucket) | `next dev` on `http://localhost:3000` | dev build, `externally_connectable` → localhost:3000, Supabase → local |
| **Production** | Supabase Cloud project (free tier) | Vercel (free tier) | prod build, published on the Chrome Web Store (STORE, since 2026-11-12), the only release channel since 2026-11-17 |

- **ENV-04** No staging in v0.
- **ENV-05** Configuration via env files (`.env.local`, never committed; `.env.example` committed). The extension's build-time config (dashboard origin, Supabase URL + publishable key, extension `key`) is injected by Vite per mode. Dev and prod builds use **different** manifest keys (different IDs, installable side by side; each dashboard env knows its own ID). The manifest `key` is a **public** key; the private keys were intentionally not kept, since unpacked builds don't need them (a Chrome Web Store iteration would use the store's signing).
- **ENV-05b** Environment variables (templates: `apps/web/.env.example`, `apps/extension/.env.example`):

| Variable | Where | Rules |
|---|---|---|
| `SITE_URL` | web | The dashboard origin; required at runtime for redirects and Origin checks (SEC-08). Pages built at build time (landing, robots, sitemap) fall back to `https://$VERCEL_PROJECT_PRODUCTION_URL`, then `http://localhost:3000` (`buildSiteUrl`, never used for security). HSTS is sent only when it is https |
| `VERCEL_PROJECT_PRODUCTION_URL` | web (set by Vercel) | Fallback for build-time pages only, see `SITE_URL` |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | web | Required; public |
| `SUPABASE_SECRET_KEY` | web (server only) | Required for the link route, account deletion, the AI call records, the LeetCode import (DATA-20) and the weekly summary (DATA-22); never `NEXT_PUBLIC_` (SEC-07) |
| `OPS_LEDGER_TOKEN` | web (server only) | Optional. Fine-grained GitHub token with read-only Contents access to the private ledger repository, for `/admin` (ADM-08); on `careeros-ops` also Pull requests: read, Commit statuses: read (RDS-41) and Actions: read (posts workflow rows, RDS-31). Production scope only. Without it `/admin` says "Ledger unavailable". Never `NEXT_PUBLIC_` (SEC-07): a production build fails when `NEXT_PUBLIC_OPS_LEDGER_TOKEN` exists. Never logged |
| `AI_ENABLED` | web (server only) | Optional. Kill switch for every AI call (DGN-40): only the exact value `true` turns them on. Not `true` in production before DGN-44 is met |
| `AI_MONTHLY_SPEND_CAP_USD` | web (server only) | Optional. Monthly spend cap in USD, calendar month in UTC (DGN-41), a plain non-negative number (value: DGN section 3). Missing or not a number = AI off |
| `AI_MODEL` | web (server only) | Optional. The AI model (DGN-57): `claude-haiku-5-5` (Anthropic, also when missing or empty) or `gpt-6-luna` (OpenAI). Any other value keeps AI off and fails a production build. After a change, redeploy; the notice and the privacy page then name the new provider |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | web (server only) | Optional. The key of each AI provider (DGN-37); only the one of the model in use is read. Anthropic: scoped to one workspace. OpenAI: a project key, in an organization that does not share its API data with OpenAI, because the privacy page says so (ADR-0016). Production scope only. Missing = AI off. Never `NEXT_PUBLIC_` (SEC-07): a production build fails when a `NEXT_PUBLIC_` twin exists. Never logged |
| `LEETCODE_IMPORT_ENABLED` | web (server only) | Optional. Kill switch for the LeetCode import (DGN-12): only the exact value `true` lets the server call `leetcode.com`. Not `true` in production before the SEC-13 text for the import is live and DGN-14 has a result (two exceptions: the minutes of the DGN-14 test and the short product owner test of #325) |
| `DIAGNOSIS_ENABLED` | web (server only) | Optional. Release switch of the Diagnosis screens and routes (DGN-56): only the exact value `true` turns them on. Not `true` in production before the SEC-13 text of #326 is live (one exception: the short product owner test of #325). `scripts/ci/integration.sh` sets it for the build and two servers, and runs a third one on port 3002 with it empty |
| `LEETCODE_GRAPHQL_STUB` | web (server only), CI | Test-only (DGN-07). `scripts/ci/integration.sh` sets it to a fake LeetCode on `http://127.0.0.1:4011`. Honoured only for `http://127.0.0.1:<port>`, with `CI` set and `VERCEL_ENV` unset; a production build fails if it exists. Never set it in Vercel |
| `OPS_GITHUB_API_STUB` | web (server only), CI | Test-only (TEST-01, #232). `scripts/ci/integration.sh` sets it to `http://127.0.0.1:4010`, a local stub of the GitHub API with invented data, so `/admin` renders in the E2E run. Honoured only for `http://127.0.0.1:<port>` and never when `VERCEL_ENV` is set; a production build fails if it exists. Never set it in Vercel |
| `EXTENSION_STORE_VERSION` | web (server only) | Optional. The extension version live in the Chrome Web Store, `major.minor.patch` (ENV-05c, #242). Missing or empty = every gated dashboard feature hidden (safe default). A malformed value fails the production build check; at request time it counts as missing (never echoed or logged). Read on every request by the server-rendered pages and the gated routes, so no page depends on it at build time; Vercel applies a changed variable only to new deployments: after changing it, **redeploy**. The product owner sets it after each store approval ([release](../../docs/process/release.md)) |
| `NEXT_PUBLIC_EXTENSION_ID` | web | Required; ID of the extension build this dashboard talks to (AUTH-06) |
| `GOOGLE_SITE_VERIFICATION` | web | Optional. Google Search Console meta-tag token on the landing page (LAND-09); read at build time |
| `EXTENSION_INSTALL_URL` | web | Optional; must be https. The landing page's install link; without it, the Chrome Web Store search for CareerOS |
| `PRIVACY_CONTROLLER`, `PRIVACY_CONTACT_EMAIL`, `DATA_REGION` | web | Shown on `/privacy` (SEC-13). Optional locally (a "not configured" marker is shown); `next.config.ts` fails the build when any is missing and `VERCEL_ENV=production` |
| Production build check | web | Amended 2026-11-12 (grill H3). When `VERCEL_ENV=production`, `next.config.ts` (`lib/env-check.ts`) fails the build unless: `SITE_URL` is https; `NEXT_PUBLIC_EXTENSION_ID` matches `^[a-p]{32}$`; `NEXT_PUBLIC_SUPABASE_URL` is https; `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is set; `EXTENSION_INSTALL_URL` is an https `chromewebstore.google.com/detail/…` URL (so the store search fallback is for non-production builds only); and the `PRIVACY_*`/`DATA_REGION` values above exist; and no `NEXT_PUBLIC_OPS_LEDGER_TOKEN` (#214) or `NEXT_PUBLIC_ANTHROPIC_API_KEY` (#321) or `NEXT_PUBLIC_OPENAI_API_KEY` (#399) is set; and `AI_MODEL` is empty or in the list of DGN-57 (#399); and `EXTENSION_STORE_VERSION` is empty or `major.minor.patch` (#242). Each message names the variable and says to set it in the Vercel project that builds production, Production scope. Preview, CI and local builds are not checked |
| `VITE_DASHBOARD_ORIGIN` | extension | Required; an origin without path, https in production builds |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | extension | Required (https URL, `sb_publishable_…` key) in production builds; development builds may omit them and report "not configured". Values that look like secrets fail the build |

- **ENV-05c** *(#242, product owner 2026-11-20)* **Extension feature gate.** The dashboard deploys when its PR merges, but an extension change reaches users only after the store approves it, so a dashboard feature that needs an extension change must not appear before then. Every such feature declares its minimum extension version in the table `EXTENSION_FEATURES` (`packages/shared`, today `problemTracking: 0.3.0`, PRB-23). The server-only variable `EXTENSION_STORE_VERSION` (ENV-05b) holds the version live in the store; a feature is **live** when that version is at least its minimum (numeric `major.minor.patch` comparison). Missing, empty or invalid variable = nothing gated is live. A gated feature is hidden in the UI **and** refused by its API (`404`), and its stored data is untouched. The **copy** about the feature (privacy page rows and section, landing FAQ 1 exception and hero demo label) is gated the same way and reads as before the feature while it is not live; the privacy page is server-rendered per request and the landing page is static (read at build time), so after changing the variable a redeploy updates both (the documented step). A malformed value counts as missing at request time (hidden, never echoed) and fails the production build check. The release process sets the variable after each store approval ([release.md](../../docs/process/release.md)) and the definition of done asks for the declaration ([contributing](../../docs/process/contributing.md)). Audit 2026-11-20: the only dashboard UI that needs an extension newer than 0.2.3 is problem tracking; the sites limit (ENT-06, 0.2.3 maps the same hint), the connect flow (an old extension is reported as "outdated", AUTH-07a) and the popup-only changes of 0.3.0 do not change what the dashboard shows, so they are not gated.
- **ENV-05a** Releases: semantic version in `manifest.json`; each release is a Chrome Web Store update, and store installs update automatically (STORE). The store is the only release channel: no GitHub Releases with unpacked zips after v0.1.1, and unpacked installs from those releases do not update by themselves. AUTH-07a surfaces outdated builds. Amended 2026-11-12 (#133); 2026-11-17 (store only).
- **ENV-06** Local OAuth: the local stack is used with seeded users (admin API) for development and tests; optionally a GitHub OAuth app for `localhost` can be configured, documented but not required.
- **ENV-07** The dashboard is **not** containerized in v0 (Vercel builds it natively); Docker is used for the backend stack, database tests and CI parity (ADR-0008).

## 3. CI (GitHub Actions)

- **ENV-08** Workflow `.github/workflows/ci.yml` on pull requests and pushes to `main` (Node from `.nvmrc`, pnpm from `packageManager`):
  1. `checks` ("Lint, typecheck, test, build"): install (`--frozen-lockfile`, cached pnpm store) → `pnpm lint` (Biome) → `actionlint` on all workflows (binary pinned by version and checksum, `scripts/ci/install-actionlint.sh`; shellcheck of the `run:` scripts included) → `node scripts/ci/audit.ts` = `pnpm audit --prod --audit-level=high` (a new advisory fails the run; when no fix exists an advisory can be ignored through an entry with reason and expiry (at most 90 days) in `.github/audit-exceptions.json`, and an expired entry fails the run) → `pnpm typecheck` → `pnpm check:spec-trace` (spec-ID traceability, TEST-02; counts in the job summary) → `pnpm check:links` (relative links and anchors in the Markdown docs, no network) → `pnpm test:coverage` (Vitest with the TEST §3 thresholds) → install Playwright's Chromium (cached, same key as `backend`) → landing responsive layout (`pnpm --filter @careeros/extension test:responsive`, TEST-01) → upload `responsive-screenshots/` as the artifact `responsive-screenshots-landing` (14 days, also when the check fails) → `pnpm build` (extension development build and dashboard) → `pnpm check:store-package` (builds the production store zip with placeholder public values, no secrets, and asserts on its `manifest.json` and file list: STORE).
  2. `backend` ("Database (Supabase in Docker)"): install → `supabase start -x studio,postgres-meta` (after moving the runner's ephemeral port range to 61000–65535, above the stack's fixed ports 54320–54329; one retry after `supabase stop`) → **incremental migrations** (`scripts/ci/incremental-migrations.sh`; only when the change adds migrations: reset to the base commit's migrations and `seed.sql`, read with `git show`, then `supabase migration up` with the full set, then pgTAP; fails when a migration that exists on the base was edited or deleted) → `pnpm db:reset` → `pnpm db:test` (pgTAP) → install Playwright's Chromium (cached) → `scripts/ci/integration.sh` (builds the dashboard and the extension, starts one dashboard server, runs the web integration, extension integration and E2E suites; E2E includes the app pages' responsive layout, TEST-01) → upload `responsive-screenshots/` as the artifact `responsive-screenshots-app` (14 days, also when a test fails) → backup → restore round trip (`scripts/ops/backup-restore-test.sh`, `age` pinned by checksum) → on failure, print the dashboard server log → `supabase stop`.

  Workflow `.github/workflows/backup.yml` runs weekly (Mondays 06:17 UTC) and on demand, only on `main`, in the GitHub environment `production-backup`: it dumps the production database (`scripts/ops/db-dump.sh`), encrypts it with `age` and stores it as an artifact for 90 days. Without `SUPABASE_DB_URL` and `BACKUP_AGE_RECIPIENT` it **fails** (amended 2026-11-13, grill H7: a skipped backup is silent), and it runs only in `vbenedito/careeros`.

  Workflow `.github/workflows/migrate.yml` ("Database migrations (production)") runs on pushes to `main` that change `supabase/migrations/**` and on demand (`mode`: `dry-run`, the default, or `apply`), only on `main`, in the same environment `production-backup`, one run at a time and never cancelled (`concurrency: migrate-production`): Supabase CLI only (`supabase/setup-cli` pinned by SHA, same version as `package.json`; no `pnpm install` in a job that holds the database URL) → (apply) encrypted backup with the same script as `backup.yml` (`scripts/ops/backup-encrypted.sh`, artifact for 90 days) → `supabase db push --dry-run` → (apply) `supabase db push --yes` → `supabase migration list` → a **read-only post-migration check** (`scripts/ops/post-migrate-check.sql` through `scripts/ops/db-readonly.sh`: `SET TRANSACTION READ ONLY`, fails when a public table has row level security off or the `private` schema is reachable by `anon`/`authenticated`; in apply mode also when production has fewer applied migrations than the repository has files), with the dry run and the migration list in the job summary. A missing `SUPABASE_DB_URL`, or `BACKUP_AGE_RECIPIENT` when applying, fails the run. The database URL is given only to the steps that need it, as an environment variable; the password is masked and connection strings are redacted from the output. Procedure: [release](../../docs/process/release.md#database-migrations), [operations §6](../../docs/operations.md#6-database-migrations).
- **ENV-09** Actions pinned to commit SHAs; minimal `permissions`.
- **ENV-12** *(grill T2, 2026-11-13)* Production smoke check: `.github/workflows/smoke.yml` runs `scripts/ci/smoke.ts` after every push to `main`, daily, and on demand. *(Amended 2026-12-29, #327.)* After a push it first waits for Vercel's production deployment of that commit (`scripts/ci/wait-for-vercel.ts`: the commit status "Vercel – careeros", or "Vercel" when one project is connected; at most 10 minutes) and then makes up to four attempts 30 s apart, because the production alias may lag. A failed deployment, or none in 10 minutes, fails the run, unless `main` already has a newer commit (then the live site is checked as it is, and the newer commit has its own run). Runs never cancel each other, because a cancelled run needs attention in the admin (ADM-18). It does not use the `deployment_status` event, which Vercel sends only while a project setting is on. A redeploy or a rollback made in Vercel has no push: start the workflow by hand. **No secrets**: the repository variables `SMOKE_SITE_URL`, `SMOKE_STORE_URL` (the Chrome Web Store detail URL; the extension ID is its last path segment), `SMOKE_SUPABASE_URL` and `SMOKE_SUPABASE_PUBLISHABLE_KEY` (public by design) are required, and a missing one fails the run. Read-only requests, each failing with a message that says what to fix: `/` answers 200 with `<link rel=canonical>` equal to `SMOKE_SITE_URL` + `/`, every "Add to Chrome" link equal to the store URL, and a `Content-Security-Policy` header; `/robots.txt` announces `Sitemap: <site>/sitemap.xml` and does not disallow `/`; `/sitemap.xml` lists `/` and `/privacy`; `/privacy` answers 200; a signed-out `/dashboard` redirects to `/sign-in` on the site (AUTH-03); the Supabase REST endpoint answers the CORS preflight for `Origin: chrome-extension://<store ID>` (POST; `apikey`, `authorization`, `content-type`) and a GET from that origin returns `Access-Control-Expose-Headers` including `Date` (SYNC-05a). The assertions are pure functions in `scripts/ci/smoke-lib.ts` with unit tests.
- **ENV-13** *(grill H2, 2026-11-13)* Daily production health check: `.github/workflows/health.yml` job `sync` (environment `production-backup`, `main` only, secret `SUPABASE_DB_URL`, only in `vbenedito/careeros`) runs `scripts/ops/health.sql` with psql from the pinned PostgreSQL image (as the backup's `pg_dump`) inside `SET TRANSACTION READ ONLY`. It selects **aggregate counts only** (no ids, emails or domains): sessions uploaded in the last 24 h and in the 7 days before (by `created_at`, the upload time), distinct uploading users in 24 h, 7 d and the 7 days before, users active in 7 d with no upload in 24 h (shown as a ratio), accounts and signups, and the extension-link rate-limit counters (AUTH-08). It **fails** (so GitHub emails the owner) when but only with enough prior activity (**activity gate**: in the 7 days before the last 24 h, at least **3 distinct uploading users** on at least **3 different days**, so low traffic cannot cause a daily alert storm): (a) no session was uploaded in the last 24 h, or (b) the last 24 h hold fewer than **25 %** of the prior 7-day daily average, a rule used only when that average is at least **20 uploads a day** (below it the volume is too small to judge). Other observations (silent-user ratio above 50 %, users at the link limit) are notes in the job summary, which holds counts only. A missing `SUPABASE_DB_URL` fails the run. The thresholds are constants in `scripts/ci/health-lib.ts`.
- **ENV-14** *(grill H7, 2026-11-13)* Backup freshness: the `backup-freshness` job of `health.yml` (job token with `actions: read`, no secrets) finds the newest successful `backup.yml` run, takes its newest unexpired dump artifact (`careeros-<date>-run<id>.sql.gz.age`, not the pre-migration ones) and **fails** when there is none or it is **8 days** old or older (weekly schedule plus a day). It catches a failing or misconfigured Backup. It **cannot** catch GitHub disabling scheduled workflows after 60 days without repository activity: that disables this check too, silently. The monthly manual check in docs/operations.md §5 covers it.

- **ENV-15** *(#176, implemented in #183)* Workflow `.github/workflows/codeql.yml` runs GitHub CodeQL for `javascript-typescript` (and `actions`) on pull requests, pushes to `main` and weekly. Actions pinned to commit SHAs and minimal `permissions` (`security-events: write` only for the analysis job), as ENV-09. Alerts show in the repository's Security tab; a new high or critical alert is fixed or dismissed with a reason before the next release.

## 4. Observability (v0-appropriate)

- **ENV-10** Extension: structured log helper with levels; debug level only in dev builds; last sync error kept in storage and shown in the popup tooltip.
- **ENV-11** Dashboard: Vercel runtime logs; route handlers log errors without PII; React error boundaries with a friendly fallback. No third-party error tracking in v0. Amended 2026-11-12 (grill H1): `error.tsx` and `global-error.tsx` report the error class name and Next.js digest (never the message) to `POST /api/client-error`, and `instrumentation.ts` `onRequestError` logs the route pattern, class name and digest; both write one coarse JSON line to the Vercel runtime log (`logServerError`). The endpoint is public, same-origin, ≤ 512 bytes, schema-checked and rate-limited per instance.
