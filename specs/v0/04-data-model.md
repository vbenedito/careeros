# 04 — Data Model & Database

Status: **Approved (2026-11-04)** · Related ADRs: 0004 (idempotent ingest)

Amended 2026-12-27 (#391, product owner): `20261227200000_diagnosis_goal.sql`. DATA-13: `diagnosis_goal` and `set_diagnosis_goal`. DATA-19: the three NeetCode columns are unused and are removed by the next migration. DATA-25 is also used by the practised count (DGN-50).

Amended 2026-12-27 (#324, product owner): DATA-22, the write path of the weekly paragraph (`20261227100000_weekly_summary.sql`): a claim per user with a lease of 120 seconds; the 7-day limit and the 60-minute wait also read `ai_calls` (DATA-24). DATA-12: the claim goes with the account.

Amended 2026-12-26 (#320): DATA-20..25 implemented in `20261226100000_diagnosis.sql`. DATA-20: the write paths, the shape of the import bookkeeping (claim, 60 s lease) and its retention. DATA-22: `paragraph`, `model` and `created_at` are null together for a failed first try. DATA-23, DATA-24: write paths. DATA-25: order of the rows.

Amended 2026-12-07 (#318): v2.0 diagnosis ([DGN](../v2/01-diagnosis.md)), proposed until v2.0 gate 5. New DATA-19 (problem catalog), DATA-20 (LeetCode username and import state), DATA-21 (imported topic counts), DATA-22 (weekly paragraph cache), DATA-23 (AI notice), DATA-24 (AI call metadata), DATA-25 (`get_problem_last_days`). DATA-12: account deletion also deletes DATA-20..24 (cascade); the catalog holds no user data.

Amended 2026-11-27 (#285, PS-a): implemented in `20261127200000_problem_rules.sql` ([PSR-22..24](../v1/05-problem-sites.md)). DATA-06b: ingest v2 checks an id against the built-in rules plus the caller's own rules (PSR-23); wire contract and reply unchanged. DATA-12: `problem_rules` is deleted with the account (`on delete cascade`). DATA-16: the stored-id check widens to `PROBLEM_ID_PATTERN` (100 characters) and the literal domain check is replaced by a `before insert` trigger that refuses with the same `23514`; a per-domain history delete is added. New DATA-18: the `problem_rules` table and its RPCs.

Amended 2026-11-27 (#241, NC-e): DATA-15 is removed: `get_problem_totals(date, date, text)` is dropped by `20261127100000_drop_get_problem_totals.sql`, the contract step of PRB section 5 (the dashboard has called only `get_problem_totals_v2` since 2026-11-20; the extension never called it). DATA-15a (`get_problem_totals_v2`) is the only per-problem totals function; its checks, ordering and limits are unchanged.

Amended 2026-11-11 (#131): `public.hostname` domain type, indexes, column-level grant, anonymous-JWT refusal, DATA-10 `NOT_AUTHENTICATED`, to match the migrations.

Amended 2026-11-12 (#145): limit 50 → 12; existing lists over the limit are kept; v1 premium may raise it.

Amended 2026-11-17 (#171): DATA-10 test note — `posix/` and `right/` zone copies are outside the "every real zone name" check; the validator is unchanged.

Amended 2026-11-17 (#176): proposed for v1 — DATA-01 limit from the plan ([ENT](../v1/02-entitlements.md)); problem slugs in a separate table `study_session_problems` (DATA-16); ingest v2 next to the current RPC (DATA-06b, [ADR-0011](../../docs/adr/0011-ingest-v2.md)); caps count only new rows (DATA-09b, grill E5); overlap rejections reported apart (grill E3); account setting (DATA-13, DATA-14); problem totals (DATA-15).

Amended 2026-11-19 (#233, proposal): problem slugs also for `neetcode.io` (`PROBLEM_DOMAINS`, [PRB-18](../v1/01-problems.md)): DATA-06b validation, the `study_session_problems.domain` check and DATA-16 take the list; DATA-15 gets a per-site variant `get_problem_totals_v2` that returns the domain. `get_problem_totals` does not return a domain, so a new function is added (expand) and the old one is dropped later (contract), see [release.md](../../docs/process/release.md). The ingest wire contract is unchanged ([ADR-0011](../../docs/adr/0011-ingest-v2.md)). Status of these changes: **Proposed**.

Amended 2026-11-20 (#237, NC-a): DATA-06b (the domain list), DATA-15a and DATA-16 (the check) implemented in `20261120100000_problem_domains.sql`; the list lives once in `private.problem_domains()`. `get_problem_totals` (DATA-15) is unchanged and still groups by slug alone, so it would add one slug across two sites; it is not called once NeetCode slugs exist (the dashboard moves to `get_problem_totals_v2` first, rollout section 5 of [PRB](../v1/01-problems.md)) and is dropped in NC-e.

Amended 2026-11-18 (#178): DATA-06b, DATA-09b and DATA-13..17 implemented in `20261118100000_ingest_v2.sql`, no longer proposed. DATA-13: clients only read `account_settings`; `set_problem_tracking` (DATA-17) is its only write path, so every change of the setting takes the per-user ingest lock. DATA-06b: a `problem` that is absent or JSON `null` means no problem; an id is in at most one reply list.

Supabase Postgres. All application tables live in `public`, have RLS **enabled and forced**, and reference `auth.users(id) ON DELETE CASCADE`, except `plans` (ENT-01, #176, proposed), which belongs to no user. Schema changes ship only as versioned migrations in `supabase/migrations/`.

## 1. Tables

### Domain type `public.hostname`

Both tables store hosts as `public.hostname`, a `text` domain that mirrors `isValidDomain()` in `packages/shared/src/domain.ts` (TRK-03). Its `CHECK` requires length ≤ 253 and rejects: uppercase letters; a leading `www.`; a trailing dot; a single label (at least two are required); labels that are empty, longer than 63 characters, or start or end with `-`; IP addresses (the last label must be 2–63 letters or an `xn--` punycode label); and any character other than `a-z`, `0-9`, `-` and `.`.

### `tracked_domains`

| Column | Type | Rules |
|---|---|---|
| `id` | `uuid` PK | `default gen_random_uuid()` |
| `user_id` | `uuid` not null | `default auth.uid()`, FK `auth.users` cascade |
| `domain` | `public.hostname` not null | normalized (TRK-03); see the domain type above |
| `created_at` | `timestamptz` not null | `default now()` |

- `UNIQUE (user_id, domain)` (its index also serves `user_id` lookups and the FK cascade).
- **DATA-01** A user may have at most **12** tracked domains (trigger-enforced). Lists that were already over the limit are kept: the user can remove sites but cannot add one while at or over the limit. *Amended 2026-11-17 (#176, proposed):* the number comes from the caller's plan (ENT-01..03; `free` = 12), and the error carries the limit and the plan (ENT-05, ENT-06). See [ENT](../v1/02-entitlements.md).

### `study_sessions` (stores intervals)

| Column | Type | Rules |
|---|---|---|
| `id` | `uuid` PK | client-generated (TRK-10) |
| `user_id` | `uuid` not null | `default auth.uid()`, FK cascade |
| `device_id` | `uuid` not null | |
| `domain` | `public.hostname` not null | same domain type |
| `started_at` | `timestamptz` not null | |
| `ended_at` | `timestamptz` not null | |
| `duration_s` | `integer` | `GENERATED ALWAYS AS (extract(epoch from ended_at - started_at)::integer) STORED` |
| `created_at` | `timestamptz` not null | `default now()` |

- **DATA-02** `CHECK (ended_at > started_at)` and `CHECK (ended_at - started_at <= interval '1830 seconds')` (`MAX_INTERVAL_S` + 30 s tolerance).
- **DATA-03** Rows are **immutable**: no UPDATE policy; DELETE only via account deletion cascade.
- Indexes: `(user_id, started_at)` for the totals (DATA-10/11); `(user_id, created_at)` for the abuse counts (DATA-09); `(user_id, device_id, started_at)` for the overlap check (DATA-09a).

No `profiles` table in v0: the dashboard passes the viewer's IANA time zone to queries (DASH-07).

## 2. Row Level Security

- **DATA-04** `tracked_domains`: `SELECT`, `INSERT`, `DELETE` where `user_id = (select auth.uid())`; no `UPDATE`.
- **DATA-05** `study_sessions`: `SELECT` where `user_id = (select auth.uid())`. `authenticated` has **no** `INSERT/UPDATE/DELETE` privilege on the table: the ingest RPCs (`ingest_study_sessions` and `ingest_study_sessions_v2`, one shared implementation, DATA-06, DATA-06b) are the only write path, so its validation and abuse guard cannot be bypassed through PostgREST.
- Grants: `anon` has no table privileges; `authenticated` gets `SELECT` on `study_sessions`, `SELECT/DELETE` on `tracked_domains` plus `INSERT` on its `domain` column only (`id`, `user_id`, `created_at` always come from their defaults), and `EXECUTE` on the public RPCs only. Helpers live in a non-exposed `private` schema. Default privileges are revoked, so every future table and function needs an explicit grant.
- **Anonymous sign-ins** (disabled, AUTH-01) carry the role `authenticated`. Restrictive policies `tracked_domains_no_anonymous` and `study_sessions_no_anonymous` refuse any JWT with `is_anonymous = true` on every command, and `ingest_study_sessions` raises `NOT_AUTHENTICATED` for such a caller (`20261110100000_security_hardening.sql`).

## 3. Functions (RPC)

All use `SET search_path = ''`, fully qualified names, and validate inputs. Read functions are `SECURITY INVOKER` (RLS applies). The ingest functions and `set_problem_tracking` are `SECURITY DEFINER` (they must write to tables clients cannot write to) and therefore **never** takes a user id as input: it uses `auth.uid()` exclusively and raises if it is null. `EXECUTE` is revoked from `public`/`anon` and granted to `authenticated`.

### `ingest_study_sessions(sessions jsonb) → uuid[]`

- **DATA-06** Rejects (error) when there is no user or the JWT is anonymous (`NOT_AUTHENTICATED`, `PT401` → HTTP 401) or the payload is not an array, has > 200 elements or is larger than 128 kB (`22023` → HTTP 400).
- **DATA-07** Per element, accepts only if: valid UUIDs, valid domain, DATA-02 holds, `started_at >= now() - interval '30 days'`, `ended_at <= now() + interval '5 minutes'`. Invalid elements are skipped, not fatal. (The extension retries elements refused only for ending in the future, SYNC-05a.)
- **DATA-08** Skips invalid elements, inserts the rest with `user_id = auth.uid()` and `ON CONFLICT (id) DO NOTHING`, and returns the ids of the **valid** elements that exist with `user_id = auth.uid()` (SYNC-04); an invalid element is never confirmed, even if its id was stored earlier. An id that collides with another user's row is therefore not returned and ends in quarantine.
- **DATA-09** Abuse guard (call-level, two indexed counts per call): raises `ABUSE_LIMIT` (`PT429` → HTTP 429) when the caller already inserted ≥ 1,000 rows in the last hour or ≥ 3,500 rows in the last 24 hours. The counts are checked once per call, before the batch, so a user can exceed a cap by at most one batch (199 rows): harmless, and simpler than partial batches. A heavy real user creates ~18 rows a day; a 30-day offline backlog (≤ ~3,000 rows) fits in the daily cap and uploads over a few hours, the extension backing off on 429 without losing data (SYNC-06). *Changed by the product owner on 2026-11-10 (security audit #110): was > 10,000 per hour with no daily cap, which let a few throwaway accounts fill the free 500 MB database.*
- **DATA-09a** An element whose interval overlaps another interval of the **same user and device**, stored or earlier in the same batch, is skipped like an invalid element (not confirmed). Extension 0.2.3 quarantines it; extensions from 0.3.0 get the reason `overlap` from ingest v2, drop it and count its time apart (SYNC-05c, #176; implemented in #179). A retry of a stored interval (same id) is not an overlap; adjacent intervals (`[start, end)`) do not overlap. Intervals from different devices may overlap (two computers). Checked under the per-user lock, so concurrent calls cannot both pass. This keeps one user's data consistent (no double-counted time from one device); it is **not** an abuse limit, since the client chooses `device_id`. Storage abuse is bounded by DATA-09.
- **DATA-09b** *(#176, grill E5)* The caps only stop **new** rows. Some batches hold only elements that are already stored for the caller (pure retries). Such a batch is confirmed, even when the caller is at a cap. A batch with at least one new row still raises `ABUSE_LIMIT` at the cap. This applies to both ingest RPCs. The reply of `ingest_study_sessions` keeps its type.

### `ingest_study_sessions_v2(sessions jsonb) → jsonb` *(#176)*

- **DATA-06b** A second ingest RPC, next to `ingest_study_sessions`, which keeps its contract for released extensions ([ADR-0011](../../docs/adr/0011-ingest-v2.md)). Same checks as DATA-06..09a (auth, batch size and bytes, per-element validation, overlap, abuse guard), same `SECURITY DEFINER` rules. Differences:
  - an element may carry `problem` (a slug, PRB-05; absent or JSON `null` = none). It is validated with the same pattern as `study_session_problems.problem_slug`. An invalid slug makes the element `invalid`. A `problem` on an element whose domain is not in `PROBLEM_DOMAINS` (`leetcode.com`, `neetcode.io`; exact match on the stored domain, so `neetcode.io.evil.com` is outside) also makes that element `invalid`. *(#233, proposal; was `leetcode.com` only.)* Only that element is rejected, never the whole batch;
  - it returns `{"confirmed": [uuid…], "rejected": [{"id": uuid, "reason": "invalid" | "future" | "overlap"}]}`: `future` = only `ended_at` too far ahead (DATA-07), `overlap` = DATA-09a, `invalid` = anything else (grill E3). An element without a valid id is left out of both lists. An id is in at most one list (a batch that repeats an id: confirmed wins);
  - the slug is stored only when the caller's problem setting is on at call time (DATA-14).
  `ingest_study_sessions` never stores a slug (it ignores a `problem` key).

### `get_daily_totals(p_from date, p_to date, p_tz text) → table(day date, seconds bigint)`

- **DATA-10** Raises `NOT_AUTHENTICATED` (`PT401` → HTTP 401) when there is no user. Returns one row per day in `[p_from, p_to]` (zero-filled), summing `duration_s` of the caller's intervals by `(started_at AT TIME ZONE p_tz)::date`. Rejects ranges > 92 days or outside 0001-01-01..2999-12-31 (`INVALID_RANGE`; the dashboard never asks for dates before year 1000) and time zones that are not ≤ 64 characters of `[A-Za-z0-9_+/-]`, contain a digit (unless `Etc/GMT±N`, N ≤ 14, or one of `EST5EDT`, `CST6CDT`, `MST7MDT`, `PST8PDT`), or that the server cannot load (`INVALID_TIME_ZONE`). The zone is checked by loading it, not by scanning `pg_timezone_names` (which reads every zone file per call, #111). Names with a digit can parse as POSIX specs, and every distinct one would stay in the connection's zone cache; a pgTAP test keeps every real zone name allowed (the `posix/` and `right/` copies of the zone tree that some images list are not canonical names and may be refused).

### `get_domain_totals(p_from date, p_to date, p_tz text) → table(domain text, seconds bigint)`

- **DATA-11** Same filters, grouped by domain, ordered by seconds desc.

### `private.link_requests` (AUTH-08 rate limit)

`user_id` (FK → `auth.users`, cascade), `created_at`, index `(user_id, created_at)`; written and counted only by the definer function `public.consume_extension_link_quota() → boolean` (authenticated only; acts on `auth.uid()`; false after 5 requests in a rolling minute), called from the link route with the user's session; the caller's rows older than 1 h are deleted by the same function.

### `get_problem_totals_v2(p_from date, p_to date, p_tz text)` *(#176, #233; the original `get_problem_totals` was removed in #241)*

- **DATA-15** *(removed 2026-11-27, #241; replaced by DATA-15a)* Same checks as DATA-10. For the caller's intervals with a slug (joined with `study_session_problems`), grouped by slug: total seconds and the last local day (`started_at AT TIME ZONE p_tz`) in `[p_from, p_to]`. Ordered by seconds desc, then slug; at most 200 rows (PRB-11). `SECURITY INVOKER`.
- **DATA-15a** *(#233, proposal)* `get_problem_totals_v2(p_from date, p_to date, p_tz text) → table(domain text, problem_slug text, seconds bigint, last_day date)`: DATA-15 grouped by `(domain, problem_slug)`, so the same slug on two sites gives two rows and is never summed (PRB-19). Ordered by seconds desc, then domain, then slug (byte order); at most 200 rows (PRB-11). Same checks, `SECURITY INVOKER`, grants to `authenticated` only. `get_problem_totals` was dropped in #241 once the dashboard used only this function (contract; section 5 of [PRB](../v1/01-problems.md)). *Acceptance (pgTAP):* two sites with the same slug give two rows; the order is as stated; another user's rows never appear.

### `account_settings` *(#176)*

- **DATA-13** One row per user: `user_id` (PK, `default auth.uid()`, FK cascade), `track_problems boolean not null default false`, `updated_at timestamptz not null default now()`. No row means off (PRB-01). RLS forced: `SELECT` only where `user_id = (select auth.uid())`; anonymous JWTs refused, as for the other tables. Clients have no `INSERT`, `UPDATE` or `DELETE` privilege: `set_problem_tracking` (DATA-17) is the only write path (*amended 2026-11-18, #178*: was client `INSERT`/`UPDATE` of `track_problems`). No `DELETE` (the row goes with the account). *Amended 2026-12-27 (#391, product owner):* also `diagnosis_goal smallint not null default 30`, checked from 10 to 100 ([DGN-49](../v2/01-diagnosis.md)); no row means 30. Its only write path is `set_diagnosis_goal(p_goal integer)`: `SECURITY DEFINER`, `search_path = ''`, `authenticated` only, under the per-user lock; a null or out of range value is `22023` and is not repeated. It does not change `track_problems` or `updated_at` of an existing row; a new row has `track_problems` off.
- **DATA-14** Server-side guard for PRB-16: `ingest_study_sessions_v2` reads `track_problems` **after** it has taken the caller's per-user ingest lock (DATA-09), so it cannot race `set_problem_tracking` (DATA-17), which takes the same lock. It stores no slug (no `study_session_problems` row) when the caller has no settings row or `track_problems` is false at that moment. The interval itself is still stored.

### `study_session_problems` *(#176)*

| Column | Type | Rules |
|---|---|---|
| `session_id` | `uuid` PK | part of the composite FK below |
| `user_id` | `uuid` not null | FK `auth.users` cascade; part of the composite FK below |
| `domain` | `public.hostname` not null | `CHECK (domain IN ('leetcode.com', 'neetcode.io'))` (`PROBLEM_DOMAINS`; *#233, proposal*: was `domain = 'leetcode.com'`, widened by dropping and re-adding `study_session_problems_domain_check`); part of the composite FK below |
| `problem_slug` | `text` not null | PRB-05 slug; `CHECK` length ≤ 100 and `PROBLEM_SLUG_PATTERN` |

- **DATA-16** Slugs live in their own table, so they can be deleted while `study_sessions` stays immutable (DATA-03 unchanged; [ADR-0011](../../docs/adr/0011-ingest-v2.md)). Ownership is enforced by the schema: a composite FK `(session_id, user_id, domain)` → `study_sessions(id, user_id, domain)` `ON DELETE CASCADE` (with a `UNIQUE (id, user_id, domain)` constraint on `study_sessions`; its index is built in the migration with a plain `CREATE`, not `CONCURRENTLY`, because `supabase db push` runs each migration in a transaction; the table is small today, so the lock is short; see ADR-0011), so a slug row always belongs to a session row of the same user on a domain of `PROBLEM_DOMAINS` (*#233, proposal*; was `leetcode.com`). Only `ingest_study_sessions_v2` inserts rows, and only for a session row that **this call newly inserted**: a retry of an interval that is already stored never adds or re-adds a slug. RLS forced: `SELECT` only, where `user_id = (select auth.uid())`; clients have no `INSERT`, `UPDATE` or `DELETE` privilege (deleting goes through DATA-17 only); anonymous JWTs refused. Index `(user_id)`.
- **DATA-17** `set_problem_tracking(p_enabled boolean, p_delete_history boolean) → void`: the only path that deletes slugs. `SECURITY DEFINER` with `SET search_path = ''` and schema-qualified names; `REVOKE ALL ON FUNCTION … FROM PUBLIC, anon`, then `GRANT EXECUTE … TO authenticated`; acting on `auth.uid()` exclusively (never a caller-supplied id); `NOT_AUTHENTICATED` without a user or with an anonymous JWT. In one transaction it takes the caller's per-user ingest lock (the same advisory lock as DATA-09, so no upload in flight can add a slug after the delete), upserts the caller's `account_settings` row, and, when `p_enabled` is false and `p_delete_history` is true, deletes every `study_session_problems` row of the caller. `p_delete_history` with `p_enabled` true is refused (`22023`). It never touches `study_sessions`.
- **DATA-18** *(#285, PS-a)* `problem_rules` ([PSR-22](../v1/05-problem-sites.md)): `id`, `user_id` (default `auth.uid()`, FK cascade, DATA-12), `domain` (no FK to `tracked_domains`), `prefix text[]`, `kind`, `label`, `confirmed_at not null`, `created_at`, `removed_at`. An active row has a prefix and a label; a removed row (tombstone) has neither. Partial unique index on `(user_id, domain, prefix)` where `removed_at is null`. RLS forced: clients read their own **active** rules only; no `INSERT`, `UPDATE` or `DELETE` privilege; anonymous JWTs refused. Write path: `add_problem_rule(p_domain, p_prefix, p_kind, p_label, p_confirmed) → uuid`, `remove_problem_rule(p_rule_id, p_delete_history) → void` and `delete_problem_history(p_domain) → void`, all `SECURITY DEFINER` with `search_path = ''`, granted to `authenticated` only, under the per-user lock of DATA-09. The cap on active rules is `plans.max_problem_rules` (ENT-01), enforced by a `before insert` trigger (error hint `PSR-15`).

### v2.0 diagnosis tables *(#318, implemented in #319 and #320)*

All follow the rules of this page: RLS enabled and forced, anonymous JWTs refused, no client `INSERT`, `UPDATE` or `DELETE` unless stated, writes only through `SECURITY DEFINER` RPCs with `search_path = ''` acting on `auth.uid()` under the per-user lock (DATA-09), or through server code with the secret key (SEC-07). #320 picked one per table (named below); every function that writes locks in one order: the per-user lock, then the user's `auth.users` row (`for key share`, so an account deletion either waits for the function or is seen by it), then, for the import, the row of the service-wide import state. A session whose account was deleted gets `NOT_AUTHENTICATED`. A user can only ever change their own rows; faking one's own imported counts affects only one's own diagnosis.

- **DATA-19** *(#318)* `problem_catalog` ([DGN-15..19](../v2/01-diagnosis.md)): `frontend_id int`, `slug text` PK (`PROBLEM_SLUG_PATTERN`, ≤ 100), `difficulty` (`Easy`, `Medium`, `Hard`), `topic_slugs text[]`, `paid boolean`, `neetcode_150 boolean`, `neetcode_250 boolean`, `neetcode_slug text null` (the D27 link, unique when set). `problem_topics`: `slug` PK, `name text`. No user column, no problem text. `authenticated` has `SELECT` only; rows change only through migrations. *Amended 2026-12-27 (#391, product owner):* `neetcode_150`, `neetcode_250` and `neetcode_slug` are unused, because the lists are not used; they keep their defaults and are removed by the next migration.
  - *Amended 2026-12-26 (#387):* `get_catalog_topics(p_slugs text[]) → table(slug text, topic_slugs text[])` is the lookup of the import (DGN-10): `SECURITY INVOKER`, `authenticated` only, at most `LEETCODE_RECENT_AC_LIMIT` slugs, unknown slugs return no row, and an error never repeats a value. It is an RPC so that a user's solved slugs travel in a request body and not in a URL, which gateway logs can keep (DGN-43).
- **DATA-20** *(#318)* `leetcode_profiles`: `user_id` PK (default `auth.uid()`, FK cascade), `username text` (`LEETCODE_USERNAME_PATTERN`, ≤ `LEETCODE_USERNAME_MAX`), `solved_easy`, `solved_medium`, `solved_hard`, `solved_all` (`int null`, ≥ 0), `imported_at timestamptz null` (last successful import), `created_at`. Owner `SELECT` only. Import bookkeeping lives in `private` (not exposed): one row per attempt (`user_id` FK cascade, `created_at`) for DGN-05; one cooldown row per account (`user_id` PK, FK cascade, `last_import_at timestamptz`), which holds no username or imported data and is **not** deleted by Remove or a username change, so the 24 h cooldown covers save, change and refresh (DGN-05); and one service-wide row (`in_flight_since`, `paused_until`) for DGN-06 and DGN-08. Removing or changing the username deletes the DATA-21 and DATA-22 rows of the user in the same transaction (DGN-03). *Amended 2026-12-26 (#320):* the four counts and `imported_at` are set together or all null.
  - **Write path of the user** (`authenticated`, acting on `auth.uid()`): `save_leetcode_username(p_username)` (`INVALID_USERNAME`, `22023`; the same username again changes nothing) and `remove_leetcode_username()`.
  - **Write path of the import** (`service_role` only, with the user id of the session: a client that could call it could hold the one slot or pause everybody): `begin_leetcode_import(p_user_id)` → one row `outcome`, `claim_id`, `username`, `next_allowed_at`. Checks in this order: `no_username`, `paused`, `cooldown`, `attempts`, `busy`, else `ok`; only `ok` records an attempt. A deleted account is `no_username`. `finish_leetcode_import(p_user_id, p_claim_id, p_solved_easy, p_solved_medium, p_solved_hard, p_solved_all, p_topics)` → boolean: in one transaction stores the counts, replaces the topics, writes the cooldown and frees the slot; false, with nothing stored and no cooldown, when the claim is not the current one of this user, or the username was changed or removed, or the account deleted, since `begin`. `fail_leetcode_import(p_user_id, p_claim_id, p_blocked)` → boolean (slot freed); `p_blocked` sets the pause of DGN-08, whatever the claim.
  - **Claim.** The service-wide row and the attempt row also hold `claim_id`; the attempt row links it to its user, so a claim used with another user changes nothing. Changing or removing the username marks the attempt `voided`: the end of that import still frees the slot, but stores nothing. The claim of a crashed import expires after a lease of 60 seconds (two calls of 5 s, plus margin): the next `begin` replaces it, and a late end of the old claim does not free the new one. Until it is replaced, a late `finish` is still accepted. Attempts older than 24 hours are deleted by the user's next `begin`.
- **DATA-21** *(#318)* `leetcode_topic_counts`: `user_id` (FK cascade), `topic_slug text`, `solved int` ≥ 0, `last_accepted_at timestamptz null` (DGN-10). PK `(user_id, topic_slug)`. Owner `SELECT` only. An import replaces all rows of the user in one transaction (`finish_leetcode_import`, at most 200 topics; the slug is not a foreign key to `problem_topics`, so an unknown tag does not fail the import). No slug, title or submission id is stored.
- **DATA-22** *(#318)* `diagnosis_summaries`: `user_id` PK (FK cascade), `paragraph text` (1..`WEEKLY_SUMMARY_MAX_CHARS`), `model text`, `created_at`, `last_failed_at timestamptz null`. One row per user (DGN-29, DGN-30). Owner `SELECT` only. *Amended 2026-12-26 (#320):* `paragraph`, `model` and `created_at` are nullable and set together; a row without them must have `last_failed_at` (a failed first try). `created_at` has no default: it is the time of the paragraph. *Amended 2026-12-27 (#324, product owner):* the 7-day limit (DGN-30) also checks the user's `ai_calls` (task `weekly_summary`, status `ok`), because the switch, Remove and a username change delete this row. After such a delete no paragraph is shown until the limit ends, and the reply gives the next date.
  - **Write path** (`service_role` only, with the user id of the session): `begin_weekly_summary(p_user_id)` → one row `outcome`, `claim_id`, `next_at`. Checks in this order: `no_account`, `notice`, `busy`, `not_due`, `retry_wait`, else `ok`. `check_weekly_summary(p_user_id, p_claim_id)` → boolean: the last step before the provider call; true only while the claim is the user's current one, has not ended, and the notice, the username and the import are those of `begin`; it writes nothing. `finish_weekly_summary(p_user_id, p_claim_id, p_paragraph, p_model)` → boolean: stores the paragraph and clears `last_failed_at`, or stores nothing and returns false when the claim is not the user's current one, or the notice, the username or the import changed since `begin`, or the account was deleted. It can be repeated after a lost reply. `fail_weekly_summary(p_user_id, p_claim_id)` ends a failed try and sets `last_failed_at`, except when the notice, the username or the import changed: no row comes back for a user who withdrew. `release_weekly_summary(p_user_id, p_claim_id)` ends a try that made no call because there was nothing to summarize or the check answered false; it is not a failure. An error never repeats a value (DGN-43).
  - **Claim.** `private.weekly_summary_claims`, one row per user (`user_id` PK, FK cascade): `claim_id`, `started_at`, how it ended (`failed_at` or `finished_at`), and the times that identify the notice, the username row and the import at `begin`. No username, number or text. The switch, Remove and a username change do not delete it. No lock is held during the AI call. A claim that never ended answers `busy` for a lease of 120 seconds (longer than the route can run) and then counts as failed from `started_at`.
- **DATA-23** *(#318)* `ai_notices`: `user_id` (FK cascade), `feature text` (`weekly_summary` in v2.0; v2.1 adds `code_review`), `accepted_at timestamptz`. PK `(user_id, feature)` (DGN-31). Owner `SELECT` only. The row's presence is the state of the **Weekly summary** switch; turning it off deletes this row and the DATA-22 row (DGN-36). Write path (`authenticated`): `accept_ai_notice(p_feature)` (accepting twice keeps the first time) and `turn_off_weekly_summary()`.
- **DATA-24** *(#318)* `ai_calls`: `id`, `user_id` (FK cascade), `task text`, `model text`, `input_tokens int`, `output_tokens int`, `latency_ms int`, `status text` (`ok`, `error`, `timeout`, `invalid_output`, `refused_by_cap`), `created_at`. Never a prompt, input or output (DGN-42). No client privilege; read by `/admin` through the admin access rules (ADM). Write path: `service_role` has `INSERT` and `SELECT`, no `UPDATE` or `DELETE`; `get_ai_usage_since(p_since timestamptz) → table(model text, input_tokens bigint, output_tokens bigint)` (`service_role` only) sums the month for DGN-41. `begin_weekly_summary` reads the user's own rows for DGN-30 (#324). `task` and `model` must look like identifiers, so no text fits in them.
- **DATA-25** *(#318)* `get_problem_last_days(p_tz text) → table(domain text, problem_slug text, last_day date)`: for the caller's stored problem rows, all time, the last local day studied per `(domain, problem_slug)`. Same time-zone checks as DATA-10, `SECURITY INVOKER`, `authenticated` only. Used by DGN-23 (b); DATA-15a stays limited to its range. Newest day first, then domain and slug: the API returns at most 1,000 rows per request, so a longer list must be read in pages. *Amended 2026-12-27 (#391, product owner):* also used by DGN-50; the NeetCode link is dropped (DGN-16).

- *Acceptance (pgTAP, #176):* `anon` and `public` have no `EXECUTE` on `set_problem_tracking`; `authenticated` has it; the function is `SECURITY DEFINER` with `search_path` set to empty.

## 4. Account deletion

- **DATA-12** A dashboard server route (service role) calls `auth.admin.deleteUser(user.id)` for the authenticated caller; cascades remove all application rows from the live database immediately. No soft delete in v0. *Amended 2026-12-07 (#318):* this covers the v2.0 rows (DATA-20..24, the private import attempts, the private cooldown row and, since #324, the private claim of the weekly summary) by `on delete cascade`; Remove of the username (DGN-03) deletes DATA-20..22 rows but keeps the cooldown row, the DATA-24 rows and the claim until account deletion; the service-wide import row and the catalog (DATA-19) hold no user data. Platform backups and auth audit logs follow Supabase's retention and are disclosed on the privacy page (SEC-13).

## 5. Acceptance criteria (pgTAP)

1. User A cannot select, insert or delete user B's rows in either table (including via RPCs).
2. `ingest_study_sessions` called twice with the same batch inserts once and returns the same ids.
3. Invalid elements are skipped and not returned.
4. Totals functions zero-fill days, respect time zone boundaries (an interval at 01:30 UTC on Tuesday counts on Tuesday in UTC and on Monday in `America/Sao_Paulo`, 22:30), and reject bad ranges/time zones.
5. Deleting a user removes all their rows.
