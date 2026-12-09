# ADR-0013 — Admin access by table, ledger in a private repository

Status: Accepted · Date: 2026-11-18 · Issue: #208 · Spec: [ADM](../../specs/v1/03-admin.md)

Amended 2026-11-21 (#252): the same token also reads the public workflow runs of `PUBLIC_REPO` for the production health card (ADM-18). If GitHub requires "Actions: read" for those calls, the page falls back to the unauthenticated public read (60 per hour per IP address, ADM-16); the build PR confirms this with the real token. Amended 2026-12-09 (#354): the token also gets Actions: read on `careeros-ops` to show the posts workflows (RDS-31); those reads have no unauthenticated fallback because the repository is private.

Amended 2026-12-09 (#344, product owner R6, [RDS-50..56](../../specs/redesign/00-redesign.md#63-posts-tab-editing-and-stop-rds-f)): the admin is no longer read-only for posts. A **second token**, `OPS_POSTS_WRITE_TOKEN` (fine-grained, `careeros-ops` only, Contents and Pull requests read and write, Vercel Production only, Sensitive), is read only by the two route handlers `POST /admin/posts/<stem>/save` and `/hold` (`lib/admin/post-write.ts`). Save commits the one record file to an **open** record PR's head branch (Contents API, `sha` = the blob the editor loaded); Stop adds the label `hold` to the record PR (open or merged, T14). Both: the ADM-02 guard (404), the SEC-08 origin check plus `Sec-Fetch-Site: same-origin`, a JSON body of at most 64 KB, a fresh uncached read of the PR (stale head → 409), schema and `validateRecord` (422), one log line per request with no token, body or caption. Never `main`, never a merge, never a comment (a comment by this login could pass for the T13 review approval). Options considered: (a) widen `OPS_LEDGER_TOKEN` to write — rejected, every read path (all five tabs) would then hold a write credential; (b) a server action — rejected, a route handler gives an explicit origin check, a body limit and a plain 404 for non-admins; (c) a GitHub App — rejected, a new installation and a private key to store for one admin's two actions. Consequences: + edits and stops no longer need a Claude session; − a leaked write token can push to any branch of `careeros-ops` and open, label or close its PRs. It cannot bypass the PR check, the marketing review approval (PST-37) or the auto-merge rules, and an edit removes the earlier approval, so the 17:05 operator task re-runs the review for that head (PST-37 amended). Accepted: one repository, Production only, expiring.

## Context
The product owner wants one private page, `/admin`, that shows how CareerOS is built: sessions, agents, tokens, review rounds, v1 progress (A1–A8). Constraints:
- The repository is **public**: the page code is public, so the page must hold no data and no admin identity.
- The data (token use per session and agent) is not user data, but it is private. It must never be in the public repo (handoff constraint) or in a public deployment artefact.
- It must cost little to build and to run (A8): Vercel free plan, Supabase free plan, no new service.
- Sessions run in a cloud sandbox that cannot reach production (`*.vercel.app`, the database), but can push to GitHub repos added to the session.

Two decisions: **who is admin** and **where the data lives**.

## Options — who is admin
1. **`admins` table, checked on the server, 404 otherwise** (A2). The user id is added once in the SQL editor; RLS lets a user read only their own row, so the check runs with the user's own session (no secret key). Needs one migration.
2. **Allowlist in an environment variable** (`ADMIN_USER_IDS` in Vercel). No migration, but the admin identity lives in deployment config, a change needs a redeploy, and it is a second place where authorization is decided (today it is all in the database).
3. **Role in Supabase `app_metadata`** (custom claim in the JWT). No table, but setting it needs the admin API or SQL on `auth.users`, the claim is cached in tokens until refresh, and it is less visible than a table.
4. **Vercel password protection or a separate deployment.** Password protection is a paid feature; a second deployment doubles config and still needs an identity check.

## Options — where the ledger lives
1. **One JSON file per session in a private GitHub repo, read server-side with a read-only fine-grained token** (A4). Sessions can already push to GitHub; no secret-holding workflow; files are immutable, so they cache well.
2. **A ledger table in Supabase.** The sandbox cannot reach the database, so writing would need a workflow holding a secret key, or a manual step per session.
3. **Files in the public repo.** Ruled out: the data is private.
4. **A Claude artifact or sheet.** Ruled out by A1 (the page is part of CareerOS) and not readable server-side by the app.

## Decision
Admin: **option 1** (table). Ledger: **option 1** (private repo).

- `admins (user_id)`: RLS on, one `select` policy `user_id = auth.uid()`, no write grants to `anon` or `authenticated`; account deletion cascades (DATA-12 pattern). The `/admin` server layout checks `getClaims()` and the row before rendering or fetching anything, and calls `notFound()` otherwise (ADM-02). Same 404 for signed out and not admin, so the page reveals nothing beyond what the public code already shows.
- Ledger: `vbenedito/careeros-ops` (private). Token: fine-grained, **Contents: read-only** on that repository only (it also reads public repos, which ADM-12 uses for issues and PRs; since #338 and #354 also Pull requests: read, Commit statuses: read and Actions: read on `careeros-ops`), stored as the server-only `OPS_LEDGER_TOKEN` in Vercel (Production only), with an expiry the product owner chooses and a calendar reminder to rotate it. Files are fetched by blob SHA and cached forever; only the tree listing and the live GitHub reads are cached for `GITHUB_CACHE_S`.
- CI only: `OPS_GITHUB_API_STUB` (loopback `http://127.0.0.1:<port>`, needs `CI`, ignored on Vercel, a production build fails if it is set) points the GitHub reads at a local stub with invented data, so TEST-01 can render `/admin` (#232).
- Writing: each session pushes its own file at the end (ADM-14). No workflow, no database write, no secret in CI.

## Consequences
+ No admin identity and no data in the public repo; the page code alone reveals nothing.
+ Authorization stays in the database, like the rest of the app, and is covered by pgTAP.
+ Running cost: one GitHub tree call per 10 minutes when the page is opened; no new service, table (besides `admins`) or job.
− A leaked `OPS_LEDGER_TOKEN` exposes the ledger (token counts, issue numbers) and allows reading public repos; since #338 and #354 it can also read the open PRs, commit statuses, workflow run logs and artifacts of `careeros-ops` (secrets are masked in logs); it cannot write. Accepted: low-value data, read-only, single repo, expiring.
− Main-session tokens are only an estimate unless `/explain-usage` is run (A3).
− A session that ends without pushing loses its record; the rule (ADM-14) and the last message to the product owner are the safeguards, not a check.
− One more migration in `supabase/`; it waits until #178 is merged and applied (one area at a time).
