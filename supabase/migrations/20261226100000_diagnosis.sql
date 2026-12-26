-- v2.0 diagnosis: LeetCode username, imported counts, weekly paragraph cache, AI notice, AI call
-- metadata and the import bookkeeping (#320). Spec: specs/v0/04-data-model.md DATA-20..25;
-- specs/v2/01-diagnosis.md §3 (the constants repeated here, see db-parity.test.ts), DGN-01..12.
-- Additive: nothing that exists today reads or writes these objects.
--
-- Lock order, the same in every function that writes:
--   1. the per-user lock of ingest (DATA-09);
--   2. the user's auth.users row, `for key share`: an account deletion locks that row first and its
--      cascades afterwards, so without this step it would deadlock with a function that already
--      holds rows of the user and then inserts one (the foreign key locks the same row);
--   3. the one row of private.leetcode_import_state, `for update` (import functions only). It comes
--      last, so waiting for a deletion of one account never blocks the imports of the others.

-- Step 2 needs UPDATE on auth.users for the owner of the functions. Stop here, before anything is
-- created, when it is missing: every function below would fail at run time.
do $$
begin
  if not has_table_privilege(current_user, 'auth.users', 'SELECT')
     or not has_table_privilege(current_user, 'auth.users', 'UPDATE') then
    raise exception 'Role % needs SELECT and UPDATE on auth.users (select ... for key share)', current_user;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- DATA-20: the public LeetCode username and the solved counts of the last successful import.
-- ---------------------------------------------------------------------------------------------
create table public.leetcode_profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  username text not null,
  solved_easy integer check (solved_easy >= 0),
  solved_medium integer check (solved_medium >= 0),
  solved_hard integer check (solved_hard >= 0),
  solved_all integer check (solved_all >= 0),
  imported_at timestamptz,
  created_at timestamptz not null default now(),
  -- LEETCODE_USERNAME_PATTERN, LEETCODE_USERNAME_MAX
  constraint leetcode_profiles_username_check check (
    char_length(username) <= 30 and username ~ '^[A-Za-z0-9_-]+$'
  ),
  -- Imported completely, or not at all.
  constraint leetcode_profiles_import_check check (
    num_nulls(solved_easy, solved_medium, solved_hard, solved_all, imported_at) in (0, 5)
  )
);

comment on table public.leetcode_profiles is
  'Public LeetCode username (not verified) and solved counts of the last import (DATA-20). '
  'Written only by save_leetcode_username, remove_leetcode_username and finish_leetcode_import.';

-- ---------------------------------------------------------------------------------------------
-- DATA-21: imported counts per topic. No problem slug, title or submission id (DGN-10).
-- The topic is not a foreign key: an import must not fail on a tag the catalog does not know yet.
-- ---------------------------------------------------------------------------------------------
create table public.leetcode_topic_counts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  topic_slug text not null,
  solved integer not null check (solved >= 0),
  last_accepted_at timestamptz,
  primary key (user_id, topic_slug),
  -- PROBLEM_SLUG_PATTERN, PROBLEM_SLUG_MAX
  constraint leetcode_topic_counts_slug_check check (
    char_length(topic_slug) <= 100 and topic_slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
  )
);

comment on table public.leetcode_topic_counts is
  'Solved count and latest known accepted date per LeetCode topic (DATA-21). Replaced as a whole '
  'by finish_leetcode_import.';

-- ---------------------------------------------------------------------------------------------
-- DATA-22: the latest weekly paragraph, or the time of a failed try, or both. paragraph, model
-- and created_at are set together; a row without them records a failed first try (DGN-30).
-- created_at has no default on purpose: it is the paragraph's creation time (DGN-29).
-- ---------------------------------------------------------------------------------------------
create table public.diagnosis_summaries (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  paragraph text,
  model text,
  created_at timestamptz,
  last_failed_at timestamptz,
  -- WEEKLY_SUMMARY_MAX_CHARS
  constraint diagnosis_summaries_paragraph_check check (char_length(paragraph) between 1 and 600),
  constraint diagnosis_summaries_content_check check (
    num_nulls(paragraph, model, created_at) = 0
    or (num_nulls(paragraph, model, created_at) = 3 and last_failed_at is not null)
  )
);

comment on table public.diagnosis_summaries is
  'Latest weekly AI paragraph per user and the last failed try (DATA-22). A row without a '
  'paragraph is a failed first try.';

-- ---------------------------------------------------------------------------------------------
-- DATA-23: AI notices the user accepted. The row's presence is the switch (DGN-36).
-- ---------------------------------------------------------------------------------------------
create table public.ai_notices (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  feature text not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, feature),
  constraint ai_notices_feature_check check (feature in ('weekly_summary'))
);

comment on table public.ai_notices is
  'One-time AI notices accepted per feature (DATA-23). Written only by accept_ai_notice and '
  'turn_off_weekly_summary.';

-- ---------------------------------------------------------------------------------------------
-- DATA-24: metadata of each AI call. Never a prompt, an input or an output (DGN-42): the checks on
-- task and model leave no room for free text.
-- ---------------------------------------------------------------------------------------------
create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task text not null,
  model text not null,
  input_tokens integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  latency_ms integer not null check (latency_ms >= 0),
  status text not null,
  created_at timestamptz not null default now(),
  constraint ai_calls_task_check check (task ~ '^[a-z][a-z0-9_]{0,49}$'),
  constraint ai_calls_model_check check (model ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$'),
  -- LlmCallStatus (apps/web/lib/llm/types.ts)
  constraint ai_calls_status_check check (
    status in ('ok', 'error', 'timeout', 'invalid_output', 'refused_by_cap')
  )
);

comment on table public.ai_calls is
  'Task, model, tokens, latency and status of each AI call (DATA-24, DGN-42). Never text. No '
  'client access.';

create index ai_calls_created_idx on public.ai_calls (created_at); -- month sum (DGN-41)
create index ai_calls_user_idx on public.ai_calls (user_id); -- FK cascade

-- ---------------------------------------------------------------------------------------------
-- DATA-20: import bookkeeping, not exposed.
-- ---------------------------------------------------------------------------------------------
-- DGN-05: one row per attempt. `claim_id` links an import to its user. `voided` is set when the
-- username is changed or removed: the import of that claim then stores nothing (DGN-03).
create table private.leetcode_import_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  claim_id uuid not null default gen_random_uuid(),
  voided boolean not null default false
);
create index leetcode_import_attempts_user_created_idx
  on private.leetcode_import_attempts (user_id, created_at);

-- DGN-05: survives Remove and a username change; goes only with the account.
create table private.leetcode_import_cooldowns (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_import_at timestamptz not null
);

-- DGN-06, DGN-08: exactly one row for the whole service. No user data (DATA-12).
create table private.leetcode_import_state (
  id boolean primary key default true check (id),
  in_flight_since timestamptz,
  claim_id uuid,
  paused_until timestamptz,
  constraint leetcode_import_state_claim_check check (num_nulls(in_flight_since, claim_id) in (0, 2))
);
insert into private.leetcode_import_state default values;

-- ---------------------------------------------------------------------------------------------
-- RLS and grants (SEC-07): clients read their own rows of DATA-20..23 and nothing of ai_calls.
-- service_role loses its default privileges, except insert and read of ai_calls (DGN-41, DGN-42):
-- the server reads the other tables with the user's session and writes them through the functions.
-- ---------------------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['public.leetcode_profiles', 'public.leetcode_topic_counts',
    'public.diagnosis_summaries', 'public.ai_notices', 'public.ai_calls',
    'private.leetcode_import_attempts', 'private.leetcode_import_cooldowns',
    'private.leetcode_import_state']
  loop
    execute 'alter table ' || t || ' enable row level security';
    execute 'alter table ' || t || ' force row level security';
    execute 'revoke all on table ' || t || ' from public, anon, authenticated, service_role';
  end loop;
end;
$$;

grant select on table public.leetcode_profiles, public.leetcode_topic_counts,
  public.diagnosis_summaries, public.ai_notices to authenticated;
grant select, insert on table public.ai_calls to service_role;

create policy leetcode_profiles_select_own on public.leetcode_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy leetcode_topic_counts_select_own on public.leetcode_topic_counts
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy diagnosis_summaries_select_own on public.diagnosis_summaries
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy ai_notices_select_own on public.ai_notices
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Same guard as the other tables: an anonymous sign-in carries role `authenticated` (disabled,
-- AUTH-01); refuse it anyway. ai_calls has no client grant and no policy at all.
create policy leetcode_profiles_no_anonymous on public.leetcode_profiles
  as restrictive
  for all to authenticated
  using (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);
create policy leetcode_topic_counts_no_anonymous on public.leetcode_topic_counts
  as restrictive
  for all to authenticated
  using (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);
create policy diagnosis_summaries_no_anonymous on public.diagnosis_summaries
  as restrictive
  for all to authenticated
  using (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);
create policy ai_notices_no_anonymous on public.ai_notices
  as restrictive
  for all to authenticated
  using (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);

-- =============================================================================================
-- Write paths of the signed-in user (act on auth.uid() only)
-- =============================================================================================

-- Steps 1 and 2 of the lock order. False when the account does not exist (any more): no row of the
-- user may then be inserted. When true, the account cannot be deleted before this transaction ends.
create function private.lock_account(p_user_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ingest_study_sessions:' || p_user_id::text, 0));
  perform 1 from auth.users where id = p_user_id for key share;
  return found;
end;
$$;

-- The signed-in caller, after locking their account. Refuses an anonymous JWT and a session whose
-- account was deleted.
create function private.lock_caller()
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'PT401';
  end if;
  if not private.lock_account(caller) then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'PT401';
  end if;
  return caller;
end;
$$;

-- DGN-03: deletes the username and everything made from it (DATA-20..22), and voids an import in
-- flight. Attempts and cooldown stay (DGN-05). The caller holds the per-user lock.
create function private.delete_leetcode_data(p_user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.leetcode_topic_counts where user_id = p_user_id;
  delete from public.diagnosis_summaries where user_id = p_user_id;
  delete from public.leetcode_profiles where user_id = p_user_id;
  update private.leetcode_import_attempts set voided = true
  where user_id = p_user_id and not voided;
end;
$$;

-- DGN-01, DGN-03: saves the username. Another username deletes the old data first; the same one
-- changes nothing.
create function public.save_leetcode_username(p_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := private.lock_caller();
  v_current text;
begin
  -- LEETCODE_USERNAME_MAX, LEETCODE_USERNAME_PATTERN
  if p_username is null or char_length(p_username) > 30 or p_username !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'INVALID_USERNAME' using errcode = '22023';
  end if;
  select username into v_current from public.leetcode_profiles where user_id = caller;
  if v_current = p_username then
    return;
  end if;
  if v_current is not null then
    perform private.delete_leetcode_data(caller);
  end if;
  insert into public.leetcode_profiles (user_id, username) values (caller, p_username);
end;
$$;

-- DGN-03: Remove. Study time, problem history, attempts and cooldown stay.
create function public.remove_leetcode_username()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.delete_leetcode_data(private.lock_caller());
end;
$$;

-- DGN-31: Continue. Accepting twice keeps the first time.
create function public.accept_ai_notice(p_feature text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := private.lock_caller();
begin
  if p_feature is distinct from 'weekly_summary' then
    raise exception 'INVALID_FEATURE' using errcode = '22023';
  end if;
  insert into public.ai_notices (user_id, feature) values (caller, p_feature)
  on conflict (user_id, feature) do nothing;
end;
$$;

-- DGN-36: the Weekly summary switch, off.
create function public.turn_off_weekly_summary()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := private.lock_caller();
begin
  delete from public.ai_notices where user_id = caller and feature = 'weekly_summary';
  delete from public.diagnosis_summaries where user_id = caller;
end;
$$;

-- =============================================================================================
-- Import lifecycle (DGN-05, DGN-06, DGN-08, DGN-10). service_role only: a client that could call
-- it could hold the one slot or pause everybody. The server route passes the session's user id.
-- =============================================================================================

-- Takes the one import slot. `outcome`: `ok` (claim_id and username set; the attempt is recorded),
-- or, with nothing recorded, `no_username`, `paused`, `cooldown`, `attempts` or `busy`;
-- next_allowed_at says when that reason ends (null for no_username).
create function public.begin_leetcode_import(p_user_id uuid)
returns table (outcome text, claim_id uuid, username text, next_allowed_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text;
  v_state private.leetcode_import_state;
  v_next timestamptz;
  v_claim uuid := gen_random_uuid();
begin
  if p_user_id is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023', detail = 'p_user_id is required';
  end if;
  if not private.lock_account(p_user_id) then
    return query select 'no_username', null::uuid, null::text, null::timestamptz;
    return;
  end if;
  select * into strict v_state from private.leetcode_import_state for update;

  select p.username into v_username from public.leetcode_profiles p where p.user_id = p_user_id;
  if v_username is null then
    return query select 'no_username', null::uuid, null::text, null::timestamptz;
    return;
  end if;

  if v_state.paused_until > now() then
    return query select 'paused', null::uuid, null::text, v_state.paused_until;
    return;
  end if;

  -- LEETCODE_IMPORT_COOLDOWN_H
  select c.last_import_at + interval '24 hours' into v_next
  from private.leetcode_import_cooldowns c where c.user_id = p_user_id;
  if v_next > now() then
    return query select 'cooldown', null::uuid, null::text, v_next;
    return;
  end if;

  -- LEETCODE_IMPORT_ATTEMPTS_MAX: the 5th newest attempt of the last 24 hours must age out.
  delete from private.leetcode_import_attempts a
  where a.user_id = p_user_id and a.created_at <= now() - interval '24 hours';
  select a.created_at + interval '24 hours' into v_next
  from private.leetcode_import_attempts a
  where a.user_id = p_user_id
  order by a.created_at desc
  offset 5 - 1 limit 1;
  if found then
    return query select 'attempts', null::uuid, null::text, v_next;
    return;
  end if;

  -- Lease: an import makes at most 2 calls of 5 s (DGN-07); after 60 s a crashed one is replaced.
  if v_state.in_flight_since > now() - interval '60 seconds' then
    return query select 'busy', null::uuid, null::text,
      v_state.in_flight_since + interval '60 seconds';
    return;
  end if;

  update private.leetcode_import_state set in_flight_since = now(), claim_id = v_claim;
  insert into private.leetcode_import_attempts (user_id, claim_id) values (p_user_id, v_claim);
  return query select 'ok', v_claim, v_username, null::timestamptz;
end;
$$;

-- Ends a claim: locks, checks that the claim belongs to the user, and frees the slot when it is the
-- current one. Returns
--   `current`: the slot was freed and the result of the import may be stored;
--   `void`: the slot was freed, but the username was changed or removed since begin, or the account
--     was deleted: store nothing;
--   `stale`: nothing changed. The claim was replaced or already ended, or it is not this user's.
create function private.end_leetcode_claim(p_user_id uuid, p_claim_id uuid)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_account boolean := private.lock_account(p_user_id);
  v_voided boolean;
begin
  perform 1 from private.leetcode_import_state s where s.claim_id = p_claim_id for update;
  if not found then
    return 'stale';
  end if;
  if v_account then
    select a.voided into v_voided from private.leetcode_import_attempts a
    where a.user_id = p_user_id and a.claim_id = p_claim_id;
    if not found then
      return 'stale';
    end if;
  else
    -- The attempt went with the account. A claim that still has an attempt is another user's.
    if exists (select 1 from private.leetcode_import_attempts a where a.claim_id = p_claim_id) then
      return 'stale';
    end if;
    v_voided := true;
  end if;
  update private.leetcode_import_state set in_flight_since = null, claim_id = null;
  return case when v_voided then 'void' else 'current' end;
end;
$$;

-- Stores a successful import and frees the slot, in one transaction. Returns false and stores
-- nothing when the claim is not the current one of this user, or the username was changed or removed (or
-- the account deleted) since begin. p_topics: [{"topic_slug", "solved", "last_accepted_at"}],
-- exactly these keys, last_accepted_at null or an ISO UTC time (Date.toISOString).
create function public.finish_leetcode_import(
  p_user_id uuid,
  p_claim_id uuid,
  p_solved_easy integer,
  p_solved_medium integer,
  p_solved_hard integer,
  p_solved_all integer,
  p_topics jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topic jsonb;
  v_at timestamptz;
begin
  if p_user_id is null or p_claim_id is null
     or num_nulls(p_solved_easy, p_solved_medium, p_solved_hard, p_solved_all) > 0
     or least(p_solved_easy, p_solved_medium, p_solved_hard, p_solved_all) < 0 then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023',
      detail = 'user, claim and four counts >= 0 are required';
  end if;
  if p_topics is null or jsonb_typeof(p_topics) <> 'array' then
    raise exception 'INVALID_TOPICS' using errcode = '22023', detail = 'array expected';
  end if;
  if jsonb_array_length(p_topics) > 200 then
    raise exception 'INVALID_TOPICS' using errcode = '22023', detail = 'at most 200 topics';
  end if;
  -- The details never repeat a value: imported numbers must not reach a log (DGN-43).
  for v_topic in select value from jsonb_array_elements(p_topics) loop
    if jsonb_typeof(v_topic) <> 'object' then
      raise exception 'INVALID_TOPICS' using errcode = '22023', detail = 'object expected';
    end if;
    if (select count(*) from jsonb_object_keys(v_topic)) <> 3
       or not v_topic ?& array['topic_slug', 'solved', 'last_accepted_at']
       or jsonb_typeof(v_topic -> 'topic_slug') <> 'string'
       or char_length(v_topic ->> 'topic_slug') > 100
       or (v_topic ->> 'topic_slug') !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
       or jsonb_typeof(v_topic -> 'solved') <> 'number'
       or (v_topic ->> 'solved') !~ '^[0-9]{1,9}$'
       or jsonb_typeof(v_topic -> 'last_accepted_at') not in ('string', 'null')
       or (v_topic ->> 'last_accepted_at')
          !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?Z$' then
      raise exception 'INVALID_TOPICS' using errcode = '22023', detail = 'invalid topic';
    end if;
    begin
      v_at := (v_topic ->> 'last_accepted_at')::timestamptz;
    exception when datetime_field_overflow or invalid_datetime_format then
      raise exception 'INVALID_TOPICS' using errcode = '22023', detail = 'invalid topic';
    end;
  end loop;
  if (select count(*) <> count(distinct value ->> 'topic_slug') from jsonb_array_elements(p_topics)) then
    raise exception 'INVALID_TOPICS' using errcode = '22023', detail = 'duplicate topic';
  end if;

  if private.end_leetcode_claim(p_user_id, p_claim_id) <> 'current' then
    return false;
  end if;

  update public.leetcode_profiles
  set solved_easy = p_solved_easy, solved_medium = p_solved_medium, solved_hard = p_solved_hard,
      solved_all = p_solved_all, imported_at = now()
  where user_id = p_user_id;
  if not found then
    return false;
  end if;

  delete from public.leetcode_topic_counts where user_id = p_user_id;
  insert into public.leetcode_topic_counts (user_id, topic_slug, solved, last_accepted_at)
  select p_user_id, value ->> 'topic_slug', (value ->> 'solved')::integer,
         (value ->> 'last_accepted_at')::timestamptz
  from jsonb_array_elements(p_topics);

  insert into private.leetcode_import_cooldowns (user_id, last_import_at) values (p_user_id, now())
  on conflict (user_id) do update set last_import_at = excluded.last_import_at;
  return true;
end;
$$;

-- Ends a failed import: frees the slot when the claim is the current one of this user (the return
-- value). p_blocked (403, 429 or a body that is not JSON) pauses every import, whatever the claim:
-- LeetCode did block the service (DGN-08). The last good data stays (DGN-11).
create function public.fail_leetcode_import(p_user_id uuid, p_claim_id uuid, p_blocked boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_freed boolean;
begin
  if p_user_id is null or p_claim_id is null or p_blocked is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023',
      detail = 'p_user_id, p_claim_id and p_blocked are required';
  end if;
  v_freed := private.end_leetcode_claim(p_user_id, p_claim_id) <> 'stale';
  -- LEETCODE_BLOCK_PAUSE_H
  if p_blocked then
    update private.leetcode_import_state set paused_until = now() + interval '24 hours';
  end if;
  return v_freed;
end;
$$;

-- =============================================================================================
-- DGN-41: token sums per model since a time, over all users. service_role only (its own SELECT).
-- =============================================================================================
create function public.get_ai_usage_since(p_since timestamptz)
returns table (model text, input_tokens bigint, output_tokens bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  -- Fail closed: a null time would match no row and read as "nothing spent".
  if p_since is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023', detail = 'p_since is required';
  end if;
  return query
  select c.model, sum(c.input_tokens)::bigint, sum(c.output_tokens)::bigint
  from public.ai_calls c
  where c.created_at >= p_since
  group by c.model;
end;
$$;

-- =============================================================================================
-- DATA-25: last local day studied per stored problem, all time. Same time-zone checks as DATA-10
-- (repeated on purpose, see get_daily_totals); invoker, so RLS applies to both tables. Newest
-- first: if the API cuts the list at its row limit, only the oldest days are lost.
-- =============================================================================================
create function public.get_problem_last_days(p_tz text)
returns table (domain text, problem_slug text, last_day date)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.uid()) is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'PT401';
  end if;
  if p_tz is null or length(p_tz) > 64 or p_tz !~ '^[A-Za-z0-9_+/-]+$'
     or (p_tz ~ '[0-9]'
         and pg_catalog.upper(p_tz) !~ '^(ETC/)?GMT[+-]?([0-9]|1[0-4])$'
         and pg_catalog.upper(p_tz) not in ('EST5EDT', 'CST6CDT', 'MST7MDT', 'PST8PDT'))
  then
    raise exception 'INVALID_TIME_ZONE' using errcode = '22023', detail = 'IANA time zone expected';
  end if;
  begin
    perform pg_catalog.timezone(p_tz, pg_catalog.now());
  exception when invalid_parameter_value then
    raise exception 'INVALID_TIME_ZONE' using errcode = '22023', detail = 'IANA time zone expected';
  end;

  return query
  select p.domain::text, p.problem_slug, max((s.started_at at time zone p_tz)::date) as last_day
  from public.study_session_problems p
  join public.study_sessions s on s.id = p.session_id
  where p.user_id = (select auth.uid())
    and s.user_id = (select auth.uid())
  group by p.domain, p.problem_slug
  order by 3 desc, p.domain::text collate pg_catalog."C", p.problem_slug collate pg_catalog."C";
end;
$$;

-- =============================================================================================
-- Function grants. Supabase's default privileges give EXECUTE on new public functions to
-- service_role (and, before 20261105110000, to anon and authenticated): name every role.
-- =============================================================================================
revoke all on function private.lock_account(uuid) from public, anon, authenticated, service_role;
revoke all on function private.end_leetcode_claim(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function private.lock_caller() from public, anon, authenticated, service_role;
revoke all on function private.delete_leetcode_data(uuid)
  from public, anon, authenticated, service_role;

revoke all on function public.save_leetcode_username(text) from public, anon, service_role;
revoke all on function public.remove_leetcode_username() from public, anon, service_role;
revoke all on function public.accept_ai_notice(text) from public, anon, service_role;
revoke all on function public.turn_off_weekly_summary() from public, anon, service_role;
revoke all on function public.get_problem_last_days(text) from public, anon, service_role;
grant execute on function public.save_leetcode_username(text) to authenticated;
grant execute on function public.remove_leetcode_username() to authenticated;
grant execute on function public.accept_ai_notice(text) to authenticated;
grant execute on function public.turn_off_weekly_summary() to authenticated;
grant execute on function public.get_problem_last_days(text) to authenticated;

revoke all on function public.begin_leetcode_import(uuid) from public, anon, authenticated;
revoke all on function
  public.finish_leetcode_import(uuid, uuid, integer, integer, integer, integer, jsonb)
  from public, anon, authenticated;
revoke all on function public.fail_leetcode_import(uuid, uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.get_ai_usage_since(timestamptz) from public, anon, authenticated;
grant execute on function public.begin_leetcode_import(uuid) to service_role;
grant execute on function
  public.finish_leetcode_import(uuid, uuid, integer, integer, integer, integer, jsonb)
  to service_role;
grant execute on function public.fail_leetcode_import(uuid, uuid, boolean) to service_role;
grant execute on function public.get_ai_usage_since(timestamptz) to service_role;

comment on function public.begin_leetcode_import(uuid) is
  'Checks username, pause, cooldown, attempts and the one slot under the per-user and service '
  'locks (DGN-05, DGN-06, DGN-08); only `ok` records an attempt. service_role only.';
