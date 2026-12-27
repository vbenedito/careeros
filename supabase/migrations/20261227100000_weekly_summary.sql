-- Write path of the weekly AI paragraph (#324): DGN-29, DGN-30, DATA-22. A claim with a lease, like
-- the LeetCode import of 20261226100000_diagnosis.sql, but one per user: the server calls `begin`,
-- reads the user's numbers, calls `check` right before it asks the provider, then `finish`, `fail`
-- or `release`. No lock is held during the provider call. Additive: nothing that exists today calls these functions.
--
-- Lock order: private.lock_account (steps 1 and 2 of 20261226100000), then the user's own rows.
--
-- Times come from clock_timestamp(), read after the lock: now() is the start of the transaction,
-- which can be long before the lock was free.

-- ---------------------------------------------------------------------------------------------
-- DATA-22: the last claim of each user. It outlives the paragraph, the notice and the username, so
-- turning the switch off and on, Remove or a username change cannot restart a wait. No text, no
-- username and no number.
--   neither failed_at nor finished_at: running; after the lease it counts as failed at started_at;
--   failed_at: the try failed;
--   finished_at: a paragraph was written (and paid), also when it was refused and not stored.
-- ---------------------------------------------------------------------------------------------
create table private.weekly_summary_claims (
  user_id uuid primary key references auth.users (id) on delete cascade,
  claim_id uuid not null,
  started_at timestamptz not null,
  -- What the user's data was at begin (private.weekly_summary_basis).
  notice_accepted_at timestamptz not null,
  profile_created_at timestamptz,
  profile_imported_at timestamptz,
  last_import_at timestamptz,
  failed_at timestamptz,
  finished_at timestamptz,
  constraint weekly_summary_claims_end_check check (num_nonnulls(failed_at, finished_at) <= 1)
);

alter table private.weekly_summary_claims enable row level security;
alter table private.weekly_summary_claims force row level security;
revoke all on table private.weekly_summary_claims from public, anon, authenticated, service_role;

comment on table private.weekly_summary_claims is
  'Last try to write a weekly paragraph, one row per user (DATA-22, DGN-30). Written only by '
  'begin_, finish_, fail_ and release_weekly_summary.';

comment on table public.diagnosis_summaries is
  'Latest weekly AI paragraph per user and the last failed try (DATA-22). A row without a '
  'paragraph is a failed first try. Written only by finish_ and fail_weekly_summary.';

-- ---------------------------------------------------------------------------------------------
-- Helpers. The caller holds the per-user lock.
-- ---------------------------------------------------------------------------------------------

-- What a paragraph is based on. No row when the notice is not accepted. A deleted and saved again
-- username has another created_at. last_import_at survives Remove: without it, a username saved,
-- imported and removed during one try would look like "no profile" at both ends.
create function private.weekly_summary_basis(p_user_id uuid)
returns table (
  notice_accepted_at timestamptz,
  profile_created_at timestamptz,
  profile_imported_at timestamptz,
  last_import_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select n.accepted_at, p.created_at, p.imported_at, c.last_import_at
  from public.ai_notices n
  left join public.leetcode_profiles p on p.user_id = n.user_id
  left join private.leetcode_import_cooldowns c on c.user_id = n.user_id
  where n.user_id = p_user_id and n.feature = 'weekly_summary';
$$;

-- True when the notice, the username and the import are still the ones of begin.
create function private.weekly_summary_claim_holds(p_claim private.weekly_summary_claims)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from private.weekly_summary_basis(p_claim.user_id) b
    where b.notice_accepted_at = p_claim.notice_accepted_at
      and (b.profile_created_at, b.profile_imported_at, b.last_import_at)
        is not distinct from
          (p_claim.profile_created_at, p_claim.profile_imported_at, p_claim.last_import_at)
  );
$$;

-- ---------------------------------------------------------------------------------------------
-- DGN-30. service_role only: the server route passes the session's user id.
-- ---------------------------------------------------------------------------------------------

-- Takes the user's claim. `outcome`: `ok` (claim_id set), or, with nothing written,
--   `no_account`: the account does not exist (any more);
--   `notice`: the notice is not accepted (DGN-31);
--   `busy`: another try is running;
--   `not_due`: a paragraph was written in the last 7 days, stored or not;
--   `retry_wait`: the last try failed, or never ended, less than 60 minutes ago.
-- next_at says when the last three end.
create function public.begin_weekly_summary(p_user_id uuid)
returns table (outcome text, claim_id uuid, next_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz;
  v_basis record;
  v_claim private.weekly_summary_claims;
  v_summary public.diagnosis_summaries;
  v_last_ok timestamptz;
  v_last_failed timestamptz;
  v_next timestamptz;
  v_id uuid := gen_random_uuid();
begin
  if p_user_id is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023', detail = 'p_user_id is required';
  end if;
  if not private.lock_account(p_user_id) then
    return query select 'no_account', null::uuid, null::timestamptz;
    return;
  end if;
  v_now := clock_timestamp();

  select * into v_basis from private.weekly_summary_basis(p_user_id);
  if not found then
    return query select 'notice', null::uuid, null::timestamptz;
    return;
  end if;

  select * into v_claim from private.weekly_summary_claims c where c.user_id = p_user_id;
  if v_claim.failed_at is null and v_claim.finished_at is null then
    -- Lease: longer than the route can live (maxDuration, 60 s). Null when there is no claim.
    v_next := v_claim.started_at + interval '120 seconds';
    if v_next > v_now then
      return query select 'busy', null::uuid, v_next;
      return;
    end if;
    -- It never ended and may have cost money: a failed try, from its start.
    v_claim.failed_at := v_claim.started_at;
  end if;

  select * into v_summary from public.diagnosis_summaries s where s.user_id = p_user_id;
  -- The calls count too: the paragraph's row is deleted by the switch, Remove and a username change.
  select max(a.created_at) filter (where a.status = 'ok'),
         max(a.created_at) filter (where a.status <> 'ok')
  into v_last_ok, v_last_failed
  from public.ai_calls a
  where a.user_id = p_user_id and a.task = 'weekly_summary';

  -- WEEKLY_SUMMARY_INTERVAL_D
  v_next := greatest(v_summary.created_at, v_claim.finished_at, v_last_ok) + interval '7 days';
  if v_next > v_now then
    return query select 'not_due', null::uuid, v_next;
    return;
  end if;

  -- WEEKLY_SUMMARY_RETRY_AFTER_MIN
  v_next := greatest(v_summary.last_failed_at, v_claim.failed_at, v_last_failed)
    + interval '60 minutes';
  if v_next > v_now then
    return query select 'retry_wait', null::uuid, v_next;
    return;
  end if;

  delete from private.weekly_summary_claims c where c.user_id = p_user_id;
  insert into private.weekly_summary_claims (user_id, claim_id, started_at, notice_accepted_at,
    profile_created_at, profile_imported_at, last_import_at)
  values (p_user_id, v_id, v_now, v_basis.notice_accepted_at, v_basis.profile_created_at,
    v_basis.profile_imported_at, v_basis.last_import_at);
  return query select 'ok', v_id, null::timestamptz;
end;
$$;

-- The last step before the provider call: true only while the claim is the user's current one, has not
-- ended, and the notice, the username and the import are still those of begin (DGN-31, DGN-36). Writes
-- nothing. The lock ends with this call, so a change in the few milliseconds between the answer and
-- the request to the provider cannot stop that request; `finish` then stores nothing.
create function public.check_weekly_summary(p_user_id uuid, p_claim_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claim private.weekly_summary_claims;
begin
  if p_user_id is null or p_claim_id is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023', detail = 'user and claim are required';
  end if;
  if not private.lock_account(p_user_id) then
    return false;
  end if;
  select * into v_claim from private.weekly_summary_claims c
  where c.user_id = p_user_id and c.claim_id = p_claim_id
    and c.failed_at is null and c.finished_at is null;
  return found and private.weekly_summary_claim_holds(v_claim);
end;
$$;

-- Stores a paragraph and ends the claim, in one transaction. Returns false and stores nothing when
-- the claim is not the user's current one or already failed, or when the notice, the username or the
-- import changed since begin (or the account was deleted). Safe to repeat: a second call returns
-- true only while the paragraph of the first one is still stored.
create function public.finish_weekly_summary(
  p_user_id uuid,
  p_claim_id uuid,
  p_paragraph text,
  p_model text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_claim private.weekly_summary_claims;
begin
  -- The details never repeat a value: the paragraph must not reach a log (DGN-43).
  if p_user_id is null or p_claim_id is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023', detail = 'user and claim are required';
  end if;
  -- WEEKLY_SUMMARY_MAX_CHARS
  if p_paragraph is null or char_length(p_paragraph) not between 1 and 600 then
    raise exception 'INVALID_PARAGRAPH' using errcode = '22023', detail = '1 to 600 characters expected';
  end if;
  -- The same rule as ai_calls.model.
  if p_model is null or p_model !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$' then
    raise exception 'INVALID_MODEL' using errcode = '22023', detail = 'model id expected';
  end if;

  if not private.lock_account(p_user_id) then
    return false;
  end if;
  v_now := clock_timestamp();
  select * into v_claim from private.weekly_summary_claims c
  where c.user_id = p_user_id and c.claim_id = p_claim_id;
  if not found or v_claim.failed_at is not null then
    return false;
  end if;

  if v_claim.finished_at is not null then
    -- The switch, Remove and a username change delete the row.
    return exists (
      select 1 from public.diagnosis_summaries s
      where s.user_id = p_user_id and s.created_at = v_claim.finished_at
    );
  end if;

  update private.weekly_summary_claims set finished_at = v_now where user_id = p_user_id;
  if not private.weekly_summary_claim_holds(v_claim) then
    return false;
  end if;
  insert into public.diagnosis_summaries (user_id, paragraph, model, created_at)
  values (p_user_id, p_paragraph, p_model, v_now)
  on conflict (user_id) do update
  set paragraph = excluded.paragraph, model = excluded.model, created_at = excluded.created_at,
      last_failed_at = null;
  return true;
end;
$$;

-- Ends a failed try. Returns false and writes nothing when the claim is not the user's current one
-- or already ended. The last good paragraph stays. last_failed_at is written only when the notice,
-- the username and the import are still those of begin, so no row comes back for a user who
-- withdrew; the wait of DGN-30 then comes from the claim.
create function public.fail_weekly_summary(p_user_id uuid, p_claim_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_claim private.weekly_summary_claims;
begin
  if p_user_id is null or p_claim_id is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023', detail = 'user and claim are required';
  end if;
  if not private.lock_account(p_user_id) then
    return false;
  end if;
  v_now := clock_timestamp();
  update private.weekly_summary_claims c set failed_at = v_now
  where c.user_id = p_user_id and c.claim_id = p_claim_id
    and c.failed_at is null and c.finished_at is null
  returning c.* into v_claim;
  if not found then
    return false;
  end if;
  if private.weekly_summary_claim_holds(v_claim) then
    insert into public.diagnosis_summaries (user_id, last_failed_at) values (p_user_id, v_now)
    on conflict (user_id) do update set last_failed_at = excluded.last_failed_at;
  end if;
  return true;
end;
$$;

-- Ends a claim that made no provider call, because there was nothing to summarize or because `check`
-- answered false: not a failure, so no wait. False when the claim is not the user's current one or already ended.
create function public.release_weekly_summary(p_user_id uuid, p_claim_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or p_claim_id is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023', detail = 'user and claim are required';
  end if;
  if not private.lock_account(p_user_id) then
    return false;
  end if;
  delete from private.weekly_summary_claims c
  where c.user_id = p_user_id and c.claim_id = p_claim_id
    and c.failed_at is null and c.finished_at is null;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Function grants: name every role (Supabase's default privileges).
-- ---------------------------------------------------------------------------------------------
revoke all on function private.weekly_summary_basis(uuid)
  from public, anon, authenticated, service_role;
revoke all on function private.weekly_summary_claim_holds(private.weekly_summary_claims)
  from public, anon, authenticated, service_role;
revoke all on function public.begin_weekly_summary(uuid) from public, anon, authenticated;
revoke all on function public.check_weekly_summary(uuid, uuid) from public, anon, authenticated;
revoke all on function public.finish_weekly_summary(uuid, uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.fail_weekly_summary(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_weekly_summary(uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_weekly_summary(uuid) to service_role;
grant execute on function public.check_weekly_summary(uuid, uuid) to service_role;
grant execute on function public.finish_weekly_summary(uuid, uuid, text, text) to service_role;
grant execute on function public.fail_weekly_summary(uuid, uuid) to service_role;
grant execute on function public.release_weekly_summary(uuid, uuid) to service_role;
