# Database design

Type: living · Owner: tech lead · Last reviewed: 2026-12-29

Low-level design of the Supabase Postgres database in `supabase/`. The rules are in [DATA](../../specs/v0/04-data-model.md), [ENT](../../specs/v1/02-entitlements.md), [PRB](../../specs/v1/01-problems.md) and SEC-07; this page shows how the migrations implement them. The big picture is in the [overview](overview.md).

## Entity relationships

```mermaid
erDiagram
  AUTH_USERS ||--o{ TRACKED_DOMAINS : "user_id (on delete cascade)"
  AUTH_USERS ||--o{ STUDY_SESSIONS : "user_id (on delete cascade)"
  AUTH_USERS ||--o{ LINK_REQUESTS : "user_id (on delete cascade)"
  AUTH_USERS ||--o| ACCOUNT_SETTINGS : "user_id (on delete cascade)"
  AUTH_USERS ||--o{ PROBLEM_RULES : "user_id (on delete cascade)"
  AUTH_USERS ||--o| LEETCODE_PROFILES : "user_id (on delete cascade)"
  AUTH_USERS ||--o{ LEETCODE_TOPIC_COUNTS : "user_id (on delete cascade)"
  AUTH_USERS ||--o| DIAGNOSIS_SUMMARIES : "user_id (on delete cascade)"
  AUTH_USERS ||--o{ AI_NOTICES : "user_id (on delete cascade)"
  AUTH_USERS ||--o{ AI_CALLS : "user_id (on delete cascade)"
  AUTH_USERS ||--o{ LEETCODE_IMPORT_ATTEMPTS : "user_id (on delete cascade)"
  AUTH_USERS ||--o| LEETCODE_IMPORT_COOLDOWNS : "user_id (on delete cascade)"
  AUTH_USERS ||--o| WEEKLY_SUMMARY_CLAIMS : "user_id (on delete cascade)"
  STUDY_SESSIONS ||--o| STUDY_SESSION_PROBLEMS : "(id, user_id, domain) (on delete cascade)"

  AUTH_USERS {
    uuid id PK
    text email
  }
  TRACKED_DOMAINS {
    uuid id PK "gen_random_uuid()"
    uuid user_id FK "default auth.uid()"
    hostname domain "unique per user"
    timestamptz created_at
  }
  STUDY_SESSIONS {
    uuid id PK "client UUID (idempotency key)"
    uuid user_id FK "default auth.uid()"
    uuid device_id
    hostname domain
    timestamptz started_at
    timestamptz ended_at
    integer duration_s "generated, stored"
    timestamptz created_at
  }
  LINK_REQUESTS {
    uuid user_id FK
    timestamptz created_at
  }
  ACCOUNT_SETTINGS {
    uuid user_id PK "default auth.uid()"
    boolean track_problems "default false"
    timestamptz updated_at
    smallint diagnosis_goal "10 to 100, default 30"
  }
  STUDY_SESSION_PROBLEMS {
    uuid session_id PK "FK with user_id, domain"
    uuid user_id FK
    hostname domain "built-in site, or a site with a rule of the user (trigger)"
    text problem_slug "problem id: a PRB-05 slug, or a PSR-07 id"
  }
  PROBLEM_RULES {
    uuid id PK "gen_random_uuid()"
    uuid user_id FK "default auth.uid()"
    hostname domain "no FK to tracked_domains"
    text_array prefix "1 to 3 literal segments; null when removed"
    text kind "slug or id"
    text label "null when removed"
    timestamptz confirmed_at "PSR-25"
    timestamptz created_at
    timestamptz removed_at "null while active"
  }
  PLANS {
    text id PK "free"
    integer max_tracked_domains "12 for free"
    integer max_problem_rules "5 for free"
  }
  PROBLEM_TOPICS {
    text slug PK
    text name
  }
  PROBLEM_CATALOG {
    text slug PK
    integer frontend_id
    text difficulty "Easy, Medium or Hard"
    text_array topic_slugs "slugs of PROBLEM_TOPICS, no FK"
    boolean paid
  }
  LEETCODE_PROFILES {
    uuid user_id PK "default auth.uid()"
    text username
    integer solved_easy "the four counts and imported_at: all or none"
    integer solved_medium
    integer solved_hard
    integer solved_all
    timestamptz imported_at
    timestamptz created_at
  }
  LEETCODE_TOPIC_COUNTS {
    uuid user_id PK
    text topic_slug PK "no FK to PROBLEM_TOPICS"
    integer solved
    timestamptz last_accepted_at "null when unknown"
  }
  DIAGNOSIS_SUMMARIES {
    uuid user_id PK
    text paragraph "null: failed first try"
    text model
    timestamptz created_at
    timestamptz last_failed_at
  }
  AI_NOTICES {
    uuid user_id PK
    text feature PK "weekly_summary"
    timestamptz accepted_at
  }
  AI_CALLS {
    uuid id PK
    uuid user_id FK
    text task
    text model
    integer input_tokens
    integer output_tokens
    integer latency_ms
    text status
    timestamptz created_at
  }
  LEETCODE_IMPORT_ATTEMPTS {
    uuid user_id FK
    timestamptz created_at
    uuid claim_id "links an import to its user"
    boolean voided "username changed or removed since"
  }
  LEETCODE_IMPORT_COOLDOWNS {
    uuid user_id PK
    timestamptz last_import_at
  }
  LEETCODE_IMPORT_STATE {
    boolean id PK "one row"
    timestamptz in_flight_since
    uuid claim_id
    timestamptz paused_until
  }
  WEEKLY_SUMMARY_CLAIMS {
    uuid user_id PK
    uuid claim_id
    timestamptz started_at
    timestamptz notice_accepted_at "this and the next three: the data at begin"
    timestamptz profile_created_at
    timestamptz profile_imported_at
    timestamptz last_import_at
    timestamptz failed_at "at most one of these two"
    timestamptz finished_at
  }
```

`auth.users` belongs to Supabase Auth. `link_requests`, the three `leetcode_import_*` tables and `weekly_summary_claims` live in the `private` schema, which PostgREST does not expose. `plans` belongs to no user: it has no foreign key, and in v1 every account is on `free` through `private.plan_of` (no per-account plan record yet, ENT-02). `problem_topics` and `problem_catalog` belong to no user either: they are reference data (DATA-19).

## Tables and types

| Object | Purpose | Rules in the database | Specs |
|---|---|---|---|
| Domain `public.hostname` | A normalized hostname | ≤ 253 chars, the `DOMAIN_PATTERN` regex, no leading `www.` | TRK-03 |
| `public.tracked_domains` | Study sites per user | `unique (user_id, domain)`; trigger `tracked_domains_limit` allows at most the number in the user's plan (12 on `free`; advisory lock per user; lists already over the limit are kept, deletes always allowed) | DATA-01, ENT-03, SYNC-09 |
| `public.study_sessions` | One row per closed interval | `ended_at > started_at`; length ≤ 1830 s; immutable; `unique (id, user_id, domain)` for the slug FK | DATA-02, DATA-03, DATA-16 |
| `public.account_settings` | One row per user; `track_problems` (off by default, no row = off) and `diagnosis_goal` (10–100, no row = 30) | Written only by `set_problem_tracking` and `set_diagnosis_goal` | DATA-13, PRB-01, DGN-49 |
| `public.study_session_problems` | Problem id of an interval, deletable while the interval stays | Composite FK `(session_id, user_id, domain)` → `study_sessions (id, user_id, domain)` cascade; column check: ≤ 100 chars matching `PROBLEM_ID_PATTERN` (widened, #285); trigger `study_session_problems_rule_check` (replaces the literal domain check, same `23514`): a domain in `private.problem_domains()` needs a slug (`PROBLEM_SLUG_PATTERN`), another domain needs a rule of the same user and an id of at most `PROBLEM_ID_MAX` (64); a domain with only a removed rule is accepted so a restore can load kept history. Inserted only by ingest v2, deleted only by `set_problem_tracking` (or the account cascade) | DATA-16, PRB-05, PRB-16, PSR-24 |
| `public.problem_rules` | A user's problem rules (PSR-22): domain, literal path prefix (1–3 segments), id kind (`slug` or `id`), label, `confirmed_at`. A removed rule is a tombstone: `removed_at` set, `prefix` and `label` null. No FK from `domain` to `tracked_domains` | Checks on kind, segment pattern and length, prefix count, label length; an active row has prefix and label, a tombstone neither; partial unique index on `(user_id, domain, prefix)` where `removed_at is null`; trigger `problem_rules_limit` (cap from `plans`, error hint `PSR-15`). Written only by `add_problem_rule`, `remove_problem_rule` and `delete_problem_history` | PSR-01, PSR-09, PSR-15, PSR-22, DATA-18 |
| `public.plans` | One row per plan, one column per limit; v1 has `free` with `max_tracked_domains = 12` and `max_problem_rules = 5` (#285). Changed only by a migration (`update public.plans set ... where id = 'free'`) | `id` primary key, `max_tracked_domains > 0`, `max_problem_rules > 0` (not null) | ENT-01 |
| `public.admins` | Users who may open `/admin`. A row means admin; rows are added **by hand in the Supabase SQL editor** by the project owner (no client role can write; no seed, no user id in the repository) | `user_id` primary key → `auth.users` on delete cascade | ADM-01, ADM-02 |
| `public.problem_topics` | LeetCode topic tags: slug and display name | `slug` primary key (`PROBLEM_SLUG_PATTERN`, ≤ 100); name 1–60 chars. Changed only by a migration | DGN-15, DATA-19 |
| `public.problem_catalog` | One row per LeetCode problem: frontend id, slug, difficulty, topics, paid flag. No problem text. **Empty until the data migration** of [`scripts/catalog`](../../scripts/catalog/README.md) (#319) | `slug` primary key; difficulty list; every topic matches the slug pattern (no FK from an array: the build script and pgTAP check that it exists). Changed only by a migration | DGN-15..19, DATA-19 |
| `public.leetcode_profiles` | Public LeetCode username (not verified) and the counts of the last import | Username pattern and length (`LEETCODE`); counts ≥ 0, set together with `imported_at` or all null | DATA-20, DGN-01..03, DGN-10 |
| `public.leetcode_topic_counts` | Solved count and latest known accepted date per topic; no problem slug or title | Topic slug pattern; `solved` ≥ 0; replaced as a whole by each import | DATA-21, DGN-10 |
| `public.diagnosis_summaries` | Latest weekly AI paragraph and the last failed try | Paragraph 1–600 characters; `paragraph`, `model` and `created_at` together or all null; all null only with `last_failed_at`. Written only by `finish_` and `fail_weekly_summary` | DATA-22, DGN-29, DGN-30 |
| `public.ai_notices` | AI notices the user accepted; a row = the switch is on | `feature` is `weekly_summary`; `provider` is an identifier | DATA-23, DGN-31, DGN-36, DGN-57 |
| `public.ai_calls` | Metadata of each AI call, never text | Status list; `task` and `model` must look like identifiers; tokens and latency ≥ 0 | DATA-24, DGN-41, DGN-42 |
| `private.leetcode_import_attempts` | One row per import attempt | Rows of 24 hours or older pruned by the user's next `begin_leetcode_import` | DATA-20, DGN-05 |
| `private.leetcode_import_cooldowns` | Time of the account's last successful import | Not deleted by a username change or Remove | DATA-20, DGN-05 |
| `private.leetcode_import_state` | The one import slot of the service and the pause after a block | Exactly one row, inserted by the migration; no user data | DATA-20, DGN-06, DGN-08 |
| `private.weekly_summary_claims` | Last try to write a weekly paragraph: ids and times only | One row per user; at most one of `failed_at` and `finished_at`. Not deleted by the switch, Remove or a username change | DATA-22, DGN-30 |
| `private.link_requests` | Rate-limit log for extension links | Rows older than 1 hour pruned on each call | AUTH-08 |

`packages/shared/src/db-parity.test.ts` fails if the `hostname` regex or limits drift from `isValidDomain()` in `packages/shared/src/domain.ts`, (ENT-11) if the `free` row set by the last migration differs from `ENTITLEMENTS` in `packages/shared`, (PSR-15) if `max_problem_rules` of the `free` row differs from `ENTITLEMENTS`, (PSR-06, PSR-07, PSR-01) if the rule limits in `problem_rules` and `add_problem_rule` differ from `PROBLEMS`, and (PRB-05, PRB-18, PSR-24) if the slug or id pattern and length in the parser, the trigger and the stored-id check differ from `PROBLEMS`, or `private.problem_domains()` differs from `PROBLEM_DOMAINS` and `BUILT_IN_PROBLEM_RULES` (the literal domain CHECK was replaced by a trigger in #285, so there is one list in SQL; the parser and the trigger call the function and hold no domain literal).

## Grants and RLS

Deny by default: the first migration revokes every client privilege and forces RLS; later migrations grant back only what DATA-04/05 allow. Default privileges also revoke access to future tables, sequences and functions, so a new object is never exposed by accident.

| Object | `authenticated` may | Policies |
|---|---|---|
| `tracked_domains` | `select`, `delete`, `insert (domain)` only | `*_select_own`, `*_insert_own`, `*_delete_own`: `user_id = (select auth.uid())`; restrictive `tracked_domains_no_anonymous` |
| `plans` | `select` only (no write grant, no write policy) | `plans_select_all` (`using (true)`: no user data); restrictive `plans_no_anonymous` |
| `problem_topics`, `problem_catalog` | `select` only (no write grant, no write policy; `service_role` cannot write either) | `*_select_all` (`using (true)`: no user data); restrictive `*_no_anonymous` |
| `admins` | `select` only (no write grant, no write policy) | `admins_select_own`: `user_id = (select auth.uid())`; restrictive `admins_no_anonymous` |
| `study_sessions` | `select` only | `study_sessions_select_own`; restrictive `study_sessions_no_anonymous` |
| `account_settings` | `select` only | `account_settings_select_own`; restrictive `account_settings_no_anonymous` |
| `study_session_problems` | `select` only | `study_session_problems_select_own`; restrictive `study_session_problems_no_anonymous` |
| `problem_rules` | `select` only | `problem_rules_select_own`: `user_id = (select auth.uid())` and `removed_at is null` (a tombstone is not readable); restrictive `problem_rules_no_anonymous` |
| `leetcode_profiles`, `leetcode_topic_counts`, `diagnosis_summaries`, `ai_notices` | `select` only (`service_role`: nothing) | `*_select_own`: `user_id = (select auth.uid())`; restrictive `*_no_anonymous` |
| `ai_calls` | nothing (`service_role`: `select`, `insert`) | none |
| `private.*` | nothing | RLS forced on every table |
| `anon` | nothing on any table or function | — |

There is no `UPDATE` grant anywhere. The two ingest RPCs (one shared implementation) are the only write path for `study_sessions` and `study_session_problems`; `set_problem_tracking` and `set_diagnosis_goal` are the only write paths for `account_settings`; `set_problem_tracking` is, with `remove_problem_rule` (delete history) and `delete_problem_history`, one of the paths that delete ids; `add_problem_rule` and `remove_problem_rule` are the only write path for `problem_rules` (DATA-05, DATA-06, DATA-06b, DATA-13, DATA-16, DATA-17, DATA-18).

## Functions (RPC)

| Function | Security | Grant | Does | Specs |
|---|---|---|---|---|
| `ingest_study_sessions(sessions jsonb) → uuid[]` | `definer`, `search_path = ''` | `authenticated` | Released contract (extension ≤ 0.2.3): `private.ingest_sessions(sessions, false)`, returns only the confirmed ids; ignores a `problem` key | DATA-06..09b, SYNC-04, [ADR-0004](../adr/0004-idempotent-ingest.md), [ADR-0011](../adr/0011-ingest-v2.md) |
| `ingest_study_sessions_v2(sessions jsonb) → jsonb` | `definer`, `search_path = ''` | `authenticated` | `private.ingest_sessions(sessions, true)`: `{"confirmed": [id], "rejected": [{"id", "reason": "invalid" \| "future" \| "overlap"}]}`; keeps a valid slug of a newly inserted interval on a `PROBLEM_DOMAINS` site (`leetcode.com`, `neetcode.io`) when the caller's setting is on | DATA-06b, DATA-14, DATA-16 |
| `private.ingest_sessions(sessions jsonb, keep_problem boolean) → jsonb` | invoker (runs as the definer wrappers), `search_path = ''` | none | Shared rules: rejects no user / anonymous (`PT401`), non-array, > 200 items, > 128 kB (`22023`); per-user advisory lock; validates each element and the overlap rule; abuse caps 1,000/h and 3,500/24 h (`ABUSE_LIMIT`, `PT429`) only when the batch has a new row (pure retries pass, DATA-09b); reads the setting after the lock; inserts with `on conflict (id) do nothing` and slug rows only for rows it inserted | DATA-06..09b, DATA-14 |
| `private.parse_session_element(jsonb, boolean)` | invoker | none | Validates one element (UUIDs, ISO timestamps with whole seconds, domain, length, ≤ 30 days old, ≤ 5 min in the future; with `true` also the `problem`: on a built-in domain a slug; on another domain the caller's own rule decides (PSR-23): an active rule needs an id of `PROBLEM_ID_PATTERN` and at most 64 characters (else `invalid`), only a removed rule stores the time and drops the id, no rule is `invalid`); returns the columns and a reason (`invalid`, `future`, or null when valid). Replaced `parse_study_session` in #178 | DATA-07, DATA-06b, PRB-05, PSR-23 |
| `add_problem_rule(p_domain, p_prefix, p_kind, p_label, p_confirmed) → uuid` | `definer`, `search_path = ''` | `authenticated` | Under the per-user ingest lock: refuses without `p_confirmed = true` (`CONFIRMATION_REQUIRED`), a domain that is not a normalized hostname (`INVALID_DOMAIN`) or not tracked by the caller (`DOMAIN_NOT_TRACKED`, exact match), a built-in domain (`BUILT_IN_DOMAIN`), a prefix outside 1–3 lower-case segments of at most 40 characters (`INVALID_PREFIX`), an unknown kind (`INVALID_KIND`), a label over 40 characters (`INVALID_LABEL`; blank = the domain), a duplicate active prefix (`23505` `DUPLICATE_RULE`); deletes the tombstones of the domain; the insert trigger enforces the cap. Refusals are `22023` with the code as message. Returns the rule id | PSR-01..09, PSR-15, PSR-16, PSR-25 |
| `remove_problem_rule(p_rule_id, p_delete_history) → void` | `definer`, `search_path = ''` | `authenticated` | Under the per-user ingest lock: keep history turns the active rule into a tombstone (`removed_at` set, `prefix` and `label` cleared); delete history first deletes the stored ids of that domain, then leaves the same tombstone (queued intervals keep their time, PSR-23 step 4). Unknown, foreign or already removed rule: `PT404` `NOT_FOUND` | PSR-13, PSR-22 |
| `delete_problem_history(p_domain) → void` | `definer`, `search_path = ''` | `authenticated` | Under the per-user ingest lock: deletes the caller's stored ids of one domain; keeps that domain's tombstones; never touches `study_sessions`, totals or other domains | PSR-13, PSR-24 |
| `private.delete_problem_domain_history(p_user_id, p_domain)` | `definer` | none | The delete shared by the two RPCs above | PSR-13 |
| `private.check_problem_row()` | `definer` (trigger) | none | `before insert` on `study_session_problems`: built-in domain → slug; another domain → a rule of the row's user and an id of at most 64 characters; else `23514` (same SQLSTATE as the old domain CHECK) | PSR-24, DATA-16 |
| `private.enforce_problem_rule_limit()` | `definer` (trigger) | none | `before insert` on `problem_rules`: reads `max_problem_rules` of `plan_of(new.user_id)`; refuses at or above it with `P0001`, hint `PSR-15`, detail `{"code":"LIMIT_REACHED","limit":5,"plan":"free","kind":"problem_rules"}`; a missing plan row refuses (fail closed) | PSR-15, ENT-03, ENT-05 |
| `set_problem_tracking(p_enabled, p_delete_history)` | `definer`, `search_path = ''` | `authenticated` | Same per-user lock as ingest; upserts the caller's setting; with `(false, true)` deletes every slug row of the caller; `(true, true)` and nulls refused (`INVALID_ARGUMENT`, `22023`); never touches `study_sessions` | DATA-17, PRB-16 |
| `set_diagnosis_goal(p_goal)` | `definer`, `search_path = ''` | `authenticated` | Under the per-user ingest lock (`private.lock_caller`): upserts the caller's goal; null or outside 10–100 is `INVALID_GOAL` (`22023`, never with the value); does not change `track_problems` | DATA-13, DGN-49 |
| `get_daily_totals(p_from, p_to, p_tz)` | `invoker` (RLS applies) | `authenticated` | One zero-filled row per local day; range ≤ 92 days; checks the time zone (`INVALID_RANGE`, `INVALID_TIME_ZONE`) | DATA-10 |
| `get_domain_totals(p_from, p_to, p_tz)` | `invoker` | `authenticated` | Seconds per domain, largest first | DATA-11 |
| `private.problem_domains() → text[]` | invoker, `immutable`, `search_path = ''` | none | The one SQL list of sites that can carry a problem slug (`PROBLEM_DOMAINS`); read by `private.parse_session_element`; also read by `private.check_problem_row` and `add_problem_rule` (the literal CHECK was dropped in #285). Changing it is a new migration | PRB-18, DATA-16 |
| `get_problem_totals_v2(p_from, p_to, p_tz)` | `invoker`, `stable`, `search_path = ''` | `authenticated` | Seconds and last local day per site and slug, returning `domain`; same checks as DATA-10; the same slug on two sites is two rows; ties by domain, then slug (byte order); at most 200 rows | DATA-15a, PRB-11, PRB-19 |
| `get_problem_last_days(p_tz)` | `invoker`, `stable`, `search_path = ''` | `authenticated` | Last local day per site and slug, all time, newest first; same time-zone checks as DATA-10. No limit in SQL: PostgREST returns at most 1,000 rows per request | DATA-25, DGN-23 |
| `get_catalog_topics(p_slugs text[])` | `invoker`, `stable`, `search_path = ''` | `authenticated` | Topic slugs of at most 20 catalog problems (`LEETCODE_RECENT_AC_LIMIT`); an unknown slug returns no row. Refuses a null list, a null slug or a longer list (`INVALID_SLUGS`, `22023`, never with a value) and an anonymous JWT (`PT401`). An RPC, because the `POST` body keeps a user's solved slugs out of the URL, which gateway logs can keep | DATA-19, DGN-10 |
| `save_leetcode_username(p_username)`, `remove_leetcode_username()` | `definer`, `search_path = ''` | `authenticated` | Under the per-user ingest lock. Another username, or Remove, deletes the profile, the topics and the paragraph and voids an import in flight; attempts and cooldown stay. The same username again changes nothing. `INVALID_USERNAME` (`22023`) | DATA-20, DGN-01, DGN-03 |
| `accept_ai_notice(p_feature, p_provider)`, `turn_off_weekly_summary()` | `definer`, `search_path = ''` | `authenticated` | Under the per-user ingest lock. Adds the `weekly_summary` row (`INVALID_FEATURE` for another one, `INVALID_PROVIDER` for a provider that is not an identifier); accepting for another provider replaces the provider and the time; off deletes it and the paragraph | DATA-23, DGN-31, DGN-36 |
| `get_leetcode_next_import() → timestamptz` | `definer`, `stable`, `search_path = ''` | `authenticated` | When the caller may import again (cooldown, else 5 attempts in 24 hours), or null; no lock, no write; not the service-wide pause or slot | DATA-20, DGN-05 |
| `begin_leetcode_import(p_user_id)` | `definer`, `search_path = ''` | `service_role` | Takes the import slot: see [LeetCode import](#leetcode-import-data-20) | DATA-20, DGN-05, DGN-06, DGN-08 |
| `finish_leetcode_import(p_user_id, p_claim_id, p_solved_easy, p_solved_medium, p_solved_hard, p_solved_all, p_topics) → boolean` | `definer`, `search_path = ''` | `service_role` | Checks the input strictly (`INVALID_ARGUMENT`, `INVALID_TOPICS`, `22023`: exact keys, slug pattern, whole counts, ISO UTC times, no duplicate, at most 200 topics), then stores everything or nothing | DATA-20, DATA-21, DGN-09, DGN-10 |
| `fail_leetcode_import(p_user_id, p_claim_id, p_blocked) → boolean` | `definer`, `search_path = ''` | `service_role` | Frees the slot; with `p_blocked` pauses every import for 24 hours | DATA-20, DGN-08, DGN-11 |
| `begin_weekly_summary(p_user_id, p_provider)` | `definer`, `search_path = ''` | `service_role` | Takes the user's claim: see [Weekly summary](#weekly-summary-data-22) | DATA-22, DGN-30 |
| `check_weekly_summary(p_user_id, p_claim_id) → boolean` | `definer`, `search_path = ''` | `service_role` | The last step before the provider call: whether the claim still runs and its data is unchanged. Writes nothing | DATA-22, DGN-31, DGN-36 |
| `finish_weekly_summary(p_user_id, p_claim_id, p_paragraph, p_model) → boolean` | `definer`, `search_path = ''` | `service_role` | Checks the paragraph and the model id (`INVALID_PARAGRAPH`, `INVALID_MODEL`, `22023`, never with the value), then stores the paragraph or nothing | DATA-22, DGN-29, DGN-30, DGN-33 |
| `fail_weekly_summary(p_user_id, p_claim_id)`, `release_weekly_summary(p_user_id, p_claim_id)` → boolean | `definer`, `search_path = ''` | `service_role` | End a try: failed (the next one waits 60 minutes), or no call was made because there was nothing to summarize or the check said no (no wait) | DATA-22, DGN-30, DGN-35 |
| `private.weekly_summary_basis(p_user_id)`, `private.weekly_summary_claim_holds(p_claim)` | invoker (run as the definer wrappers) | none | The times that identify the notice, the username row and the import; whether they are still those of the claim | DGN-03, DGN-30, DGN-36 |
| `get_ai_usage_since(p_since)` | `invoker`, `stable`, `search_path = ''` | `service_role` | Token sums per model over all users since a time; a null time is an error | DATA-24, DGN-41 |
| `private.lock_account(p_user_id) → boolean` | invoker (runs as the definer wrappers) | none | Locks 1 and 2 of the [LeetCode import](#leetcode-import-data-20), also used by the weekly summary; false when the account does not exist | DATA-09, DATA-12 |
| `private.lock_caller() → uuid` | invoker (runs as the definer wrappers) | none | Refuses no user, an anonymous JWT or a deleted account (`PT401`), locks the account, returns the caller | DATA-09, DATA-20 |
| `private.end_leetcode_claim(p_user_id, p_claim_id) → text` | invoker (runs as the definer wrappers) | none | Checks the owner of the claim and frees the slot: `current`, `void` (freed, store nothing) or `stale` (nothing changed). Shared by `finish` and `fail` | DATA-20, DGN-06 |
| `private.delete_leetcode_data(p_user_id)` | invoker (runs as the definer wrappers) | none | The delete shared by a username change and Remove | DGN-03 |
| `consume_extension_link_quota() → boolean` | `definer` | `authenticated` | Records one request for `auth.uid()`; false above 5 per minute | AUTH-08 |
| `private.plan_of(p_user_id uuid) → text` | `invoker`, `search_path = ''` | none | Plan of a user; `'free'` for everyone in v1. A later per-account plan changes only this function | ENT-02, ENT-12 |
| `private.enforce_tracked_domain_limit()` | `definer` | none (trigger) | Site limit: reads `max_tracked_domains` of `plan_of(new.user_id)` from `plans`; refuses the insert at or above it; a missing plan row refuses too (fail closed) | DATA-01, ENT-03, ENT-05 |

### WHERE is required (`safeupdate`)

Supabase loads the `safeupdate` library for API connections (PostgREST signs in as `authenticator`). It refuses an `UPDATE` or `DELETE` without `WHERE` with SQLSTATE `21000`, inside `SECURITY DEFINER` functions too. **Every `UPDATE` and `DELETE` in a function needs a `WHERE`**, also on a table with one row (`where id` on `private.leetcode_import_state`, #387). `on conflict do update` is not affected.

pgTAP connects as `postgres`, without the library and without the right to load it, so it cannot see this. Two checks do: `db-parity.test.ts` reads the latest definition of every function in the migrations, and `apps/web/tests/integration/safe-update.int.test.ts` runs the import and weekly summary functions and `set_diagnosis_goal` signed in as `authenticator`.

### LeetCode import (DATA-20)

One import is three steps of the server route: `begin_leetcode_import`, at most two calls to LeetCode, then `finish_leetcode_import` or `fail_leetcode_import`. The functions are for `service_role` only, because a client that could call them could hold the one slot or pause everybody.

- **Locks**, in this order in every function that writes: (1) the per-user ingest lock; (2) the user's `auth.users` row, `for key share` (both in `private.lock_account`); (3) the row of `private.leetcode_import_state`, `for update`. Parallel requests therefore cannot both pass a check. Step 2 is there for account deletion, which locks the `auth.users` row first and its cascades afterwards: it now waits for the function, or the function waits and then finds no account. The service row comes last, so that wait never blocks the imports of other users. Step 2 needs `UPDATE` on `auth.users` for the function owner; the migration stops with an error when it is missing.
- **`begin`** returns `outcome`: `no_username`, `paused`, `cooldown`, `attempts` or `busy` (checked in this order) with `next_allowed_at`, or `ok` with `claim_id` and `username`. Only `ok` records an attempt.
- **Lease.** The slot of a crashed import can be taken again after 60 seconds. The old claim is then no longer the current one, so its late `finish` or `fail` frees nothing and stores nothing.
- **Owner of the claim.** `finish` and `fail` first look for the claim in the user's own attempt rows; a claim of another user changes nothing. After an account deletion the attempt row is gone, and the slot is freed only when no other user's attempt holds the claim.
- **Username changed or removed meanwhile.** Both mark the user's attempt rows `voided`, so `finish` frees the slot, returns false and stores nothing, not even the cooldown.
- **A refused input** (`22023`) rolls back and leaves the slot taken: the route must then call `fail_leetcode_import`, or the slot waits for its lease.

### Weekly summary (DATA-22)

One paragraph is four steps of the server route: `begin_weekly_summary`, `check_weekly_summary` right before the provider call, one call to the AI provider, then `finish_weekly_summary` or `fail_weekly_summary` (`release_weekly_summary` when there is nothing to summarize or the check says no). Each function takes locks 1 and 2 of the import (`private.lock_account`), and no lock is held during the provider call.

- **`begin`** returns `outcome`: `no_account`, `notice`, `busy`, `not_due` or `retry_wait` (checked in this order) with `next_at` for the last three, or `ok` with `claim_id`. Only `ok` writes. `notice` also means that the notice was accepted for another provider than `p_provider` (DGN-57).
- **7 days** run from the latest of: the stored paragraph, the user's last `ok` call in `ai_calls`, and the last `finished_at` of the claim. The last two survive the switch, Remove and a username change.
- **60 minutes** run from the latest of: `last_failed_at`, the last call that is not `ok`, and `failed_at` of the claim.
- **Lease.** A claim that never ended is `busy` for 120 seconds (the route stops after 60) and then counts as failed at `started_at`, because its call may have cost money.
- **Data changed meanwhile.** The claim holds the times of the notice, the username row, its import and the account's last import. When one of them is different, `check` answers false (no call, nothing waits) and `finish` stores nothing. Only a change in the few milliseconds after `check`, or during the call, still costs a call. The last one catches a username that was saved, imported and removed during one try. The server reads the user's numbers after `begin`, so every later import, username or notice change is seen.
- **Repeat.** `finish` can be called again after a lost reply: it answers true only while its own paragraph is still stored. A replaced or failed claim stores nothing.
- **Time** is `clock_timestamp()`, read after the lock: `now()` is the start of the transaction, before the wait.

### Limit error (ENT-05, ENT-06; PSR-15 for problem rules)

When the site limit is reached, the trigger raises:

| Field | Value |
|---|---|
| `errcode` | `P0001` (unchanged; PostgREST answers HTTP 400) |
| `hint` | `DATA-01` (unchanged; released extension 0.2.3 maps it to `LIMIT_REACHED`) |
| `message` | `A user can track at most 12 domains` (same format; the number comes from the plan) |
| `detail` | `{"code":"LIMIT_REACHED","limit":12,"plan":"free"}` (new; PostgREST returns it as `details`) |

The cap on problem rules raises the same shape from `problem_rules_limit`: message `A user can add at most 5 problem rules`, `hint` `PSR-15`, and `kind: "problem_rules"` added to `detail`.

New fields are only added to `detail`, so older clients are unaffected. New clients read it with `LimitErrorDetailsSchema` / `parseLimitErrorDetails` in `packages/shared` and fall back to the hint when `details` is missing or invalid (ENT-07). The trigger runs on insert only, so a list already over the limit stays and its owner can still remove sites.

Account deletion has no RPC: the dashboard calls `auth.admin.deleteUser` with the secret key and the foreign keys cascade to every application row (DATA-12, AUTH-13).

## Indexes

| Index | Serves |
|---|---|
| `tracked_domains_user_domain_key` (unique) | Per-user lookups, duplicates, FK cascade |
| `study_sessions_pkey` (`id`) | Idempotent insert |
| `study_sessions_user_started_idx (user_id, started_at)` | Totals by period, FK cascade |
| `study_sessions_user_created_idx (user_id, created_at)` | Abuse-cap counts |
| `study_sessions_user_device_started_idx (user_id, device_id, started_at)` | Overlap check (DATA-09a) |
| `study_sessions_id_user_domain_key` (unique `id, user_id, domain`) | Target of the slug FK (DATA-16); built with a plain `CREATE` inside the migration transaction |
| `study_session_problems_pkey` (`session_id`) | One slug per interval; join in `get_problem_totals_v2` |
| `study_session_problems_user_idx (user_id)` | History delete, RLS, FK cascade |
| `problem_rules_active_key` (unique `user_id, domain, prefix` where `removed_at is null`) | No duplicate prefix among active rules; removed rows never block a re-add (PSR-09) |
| `problem_rules_user_domain_idx (user_id, domain)` | Rule lookup of ingest (active or removed), history delete, FK cascade |
| `leetcode_profiles_pkey`, `leetcode_topic_counts_pkey`, `diagnosis_summaries_pkey`, `ai_notices_pkey`, `leetcode_import_cooldowns_pkey`, `weekly_summary_claims_pkey` (`user_id` first) | Own-row reads, FK cascade |
| `ai_calls_created_idx (created_at)` | Month sum (DGN-41) |
| `ai_calls_user_idx (user_id)` | Last calls of a user (DGN-30), FK cascade |
| `leetcode_import_attempts_user_created_idx (user_id, created_at)` | Attempt count and prune, FK cascade |
| `link_requests_user_created_idx (user_id, created_at)` | Quota count and prune |

## Retention and cleanup

| Data | Kept |
|---|---|
| `tracked_domains`, `study_sessions` | Until the user deletes them (sites) or the account (cascade). No soft delete |
| `study_session_problems` | Until the user turns the setting off with "delete history" (PRB-16) or deletes the account |
| `account_settings` | Until the account is deleted |
| `problem_rules` | Active rules until the user removes them or deletes the account; a tombstone (no prefix, no label) until the user adds a rule on the domain again or deletes the account (a history delete keeps it) |
| `leetcode_profiles`, `leetcode_topic_counts` | Until the user removes or changes the username, or deletes the account |
| `diagnosis_summaries` | Until the username is removed or changed, the switch is turned off, or the account is deleted |
| `ai_notices` | Until the switch is turned off or the account is deleted |
| `ai_calls`, `private.leetcode_import_cooldowns` | Until the account is deleted |
| `private.weekly_summary_claims` | The last try only, until the account is deleted |
| `private.leetcode_import_attempts` | Rows of 24 hours or older are deleted by the next import request of the same user |
| `private.link_requests` | Rows older than 1 hour are deleted by the next request of the same user |
| Backups | 90 days as encrypted workflow artifacts ([operations §4](../operations.md#4-backups)) |

There is no scheduled job (`pg_cron`) in the database. The privacy page describes retention for users (SEC-13): check its text when a period here changes.

## Migrations

Append-only; never edit an applied migration (AGENTS.md).

| File | Adds |
|---|---|
| `20261105100000_core_schema.sql` | `hostname` domain, both tables, site-limit trigger (50, lowered to 12 by `20261112100000`), forced RLS, revokes |
| `20261105110000_rls_policies.sql` | Grants, owner policies, default privileges |
| `20261105120000_ingest_study_sessions.sql` | `parse_study_session`, `ingest_study_sessions`, `created_at` index |
| `20261105130000_totals_rpcs.sql` | `get_daily_totals`, `get_domain_totals` |
| `20261105140000_extension_link_rate_limit.sql` | `link_requests`, `consume_extension_link_quota` |
| `20261110100000_security_hardening.sql` | Upload caps, payload size, overlap check and index, anonymous-refusing policies, bounded totals inputs (#110, #111) |
| `20261112100000_tracked_domain_limit_12.sql` | Site limit 50 → 12; existing rows kept (#145) |
| `20261117100000_entitlements.sql` | `plans` (`free` = 12), `private.plan_of`, site-limit trigger reads the plan and raises the error with `detail` (#177) |
| `20261118100000_ingest_v2.sql` | `account_settings`, `study_session_problems`, `private.ingest_sessions` behind `ingest_study_sessions` and the new `ingest_study_sessions_v2`, caps only for new rows, `set_problem_tracking`, `get_problem_totals` (dropped in `20261127100000`); drops `parse_study_session` (#178, ADR-0011) |
| `20261118110000_admins.sql` | `admins` (ADM-01): own-row read only, no client write, rows added by hand (#213, ADR-0013) |
| `20261120100000_problem_domains.sql` | Expand step of NeetCode problems: `private.problem_domains()`, the widened domain check, the v2 element parser reads the list, `get_problem_totals_v2`; `get_problem_totals` unchanged until the contract step (#237, #233, PRB-18..20) |
| `20261127100000_drop_get_problem_totals.sql` | Contract step: drops `get_problem_totals(date, date, text)`; `get_problem_totals_v2` is the only per-problem totals function (#241, NC-e, DATA-15a) |
| `20261127200000_problem_rules.sql` | Expand step of user problem rules: `plans.max_problem_rules`, `problem_rules` and its RPCs (add, remove, per-domain history delete), the cap trigger, the widened stored-id check, the insert trigger that replaces the domain CHECK, the v2 parser checks ids by rule (#285, PS-a, PSR-15..25) |
| `20261223100000_problem_catalog.sql` | `problem_topics` and `problem_catalog`, empty: read-only for signed-in users, no client or `service_role` write (#319, DGN-15..19, DATA-19) |
| `20261226100000_diagnosis.sql` | `leetcode_profiles`, `leetcode_topic_counts`, `diagnosis_summaries`, `ai_notices`, `ai_calls`, the private import bookkeeping, their functions and `get_problem_last_days` (#320, DATA-20..25) |
| `20261226200000_import_state_where.sql` | `begin_leetcode_import`, `private.end_leetcode_claim` and `fail_leetcode_import` again, with `where id` on the updates of the import state (#387) |
| `20261226210000_catalog_topics.sql` | `get_catalog_topics` (#387, for #322, DATA-19) |
| `20261227100000_weekly_summary.sql` | `private.weekly_summary_claims` and `begin_`, `check_`, `finish_`, `fail_` and `release_weekly_summary` (#324, DATA-22) |
| `20261227200000_diagnosis_goal.sql` | Marks the NeetCode columns of `problem_catalog` as unused (table comment); adds `account_settings.diagnosis_goal` and `set_diagnosis_goal` (#391, DATA-13, DATA-19) |
| `20261227210000_drop_neetcode_columns.sql` | Contract step: drops the three NeetCode columns of `problem_catalog` and their constraint (#391, DATA-19) |
| `20261228100000_leetcode_next_import.sql` | `get_leetcode_next_import` (#325, DATA-20) |
| `20261229110000_ai_notice_provider.sql` | `ai_notices.provider`; `accept_ai_notice` and `begin_weekly_summary` again, with the provider (#399, DATA-22, DATA-23) |

How they reach production: [release process](../process/release.md#database-migrations).

## Tests (pgTAP)

`pnpm db:test` runs `supabase/tests/database` against the local stack; CI runs it on every pull request (ENV-08).

| File | Covers |
|---|---|
| `000_smoke` | pgTAP runner, schemas, Postgres ≥ 17 |
| `001_helpers` | Shared helpers (test users, role switching) |
| `010_schema` | Tables, types, constraints, trigger (DATA-01..03) |
| `020_rls` | Grants and cross-user isolation (DATA-04/05, SEC-07) |
| `030_ingest` | Ingest validation and idempotency (DATA-06..09, SYNC-04/05) |
| `040_totals` | Totals, time zones, ranges (DATA-10/11, DASH-07) |
| `050_link_quota` | Link rate limit (AUTH-08) |
| `060_security` | Caps, overlaps, payload size, anonymous callers, catalog-wide exposure checks |
| `070_domain_limit` | 12-site limit; lists over the limit can delete, not insert (DATA-01, #145) |
| `090_rls_policies` | Every policy ties access to the caller; `plans`, `problem_topics` and `problem_catalog` are the read-only reference exceptions (SEC-07, ENT-01, DGN-19) |
| `100_entitlements` | `plans`, `plan_of`, limit from the plan, error code, hint and details, changed `free` row (ENT-01..06) |
| `110_ingest_v2` | ADR-0011 compatibility plan items 1–3, 6, 7: old contract, v2 reasons and slugs, shared rules and caps for pure retries, grants, setting and history delete, problem totals (DATA-06b, DATA-09b, DATA-13..17) |
| `120_admins` | `admins`: own row only, no client insert, update or delete, anonymous refusal, cascade (ADM-01) |
| `130_problem_domains` | The widened check and the one list, v2 ingest of `neetcode.io` and of domains outside the list (only that element `invalid`), old clients (0.2.3, 0.3.0), `get_problem_totals_v2` with two sites and its grants (invoker, authenticated only), the old function is gone, RLS, history delete across sites (PRB-16, PRB-18..20, DATA-15a) |
| `140_problem_rules` | Rule insert checks (tracked, built-in, lookalike, prefix, kind, label, confirmation, duplicate), cap and `PSR-15` error, grants, RLS, tombstone and re-add, per-domain delete, ingest by rule (the five cases of PSR-23), the insert trigger, account deletion, extension 0.2.3 / 0.3.0 / 0.3.1 fixtures (PSR-01..25, PRB-20) |
| `150_problem_catalog` | Exact columns, checks, grants (also `service_role`), read by every signed-in user, anonymous refusal, account deletion leaves it unchanged; shipped rows are consistent (DGN-15..19, DATA-19) |
| `160_diagnosis` | Exact columns, checks, grants per role, isolation, anonymous refusal; username save, change and Remove; every `begin` outcome, rolling attempts, cooldown, lease, stale claim, username changed during an import, claim of another user, pause; no action of one user changes a row of another; topic replace and strict input; notice and switch; usage sums; last days and time zones; account deletion during an import (DATA-20..25, DGN-01..11, DGN-31, DGN-36, DGN-41, DGN-42) |
| `170_catalog_topics` | `get_catalog_topics`: definition and grants, known and unknown slugs, the limit of 20, errors that never repeat a slug, anonymous refusal (DATA-19, DGN-10, DGN-43) |
| `180_weekly_summary` | Columns, grants and refusals; every `begin` outcome and its time; `check` for a running, ended, replaced and foreign claim; lease, replaced and repeated ends, claim of another user; the switch, Remove and a username change do not restart the waits; notice, username or import changed during a try; account deletion during a try (DATA-22, DGN-29..36, DATA-12) |
| `190_diagnosis_goal` | The goal column, its default and check; `set_diagnosis_goal` grants, refusals and range; tracking and goal do not change each other; isolation; account deletion (DATA-13, DGN-49) |
| `200_leetcode_next_import` | `get_leetcode_next_import` grants and refusals; cooldown, attempts and their order; isolation; the pause is not told (DGN-05, DATA-20) |

## Backups

Weekly data-only dump of `auth.users`, `auth.identities`, `tracked_domains`, `study_sessions`, `account_settings`, `study_session_problems`, `problem_rules`, `admins`, `leetcode_profiles`, `leetcode_topic_counts`, `diagnosis_summaries`, `ai_notices` and `ai_calls` (`plans`, `problem_topics` and `problem_catalog` come from the migrations), encrypted with age; restore = migrations + dump. Procedure and checks: [operations §4](../operations.md#4-backups).
