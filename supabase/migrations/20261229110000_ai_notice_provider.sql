-- The AI notice is accepted for one provider (#399): DGN-31, DGN-57, DATA-23. The provider can change
-- with a server setting, and an acceptance that named another company does not count for the new one.
--
-- Both functions get a new last argument with the default 'anthropic', the only provider until now.
-- So the release before this one keeps working during the deployment and after a rollback: it shows
-- the notice that names Anthropic and calls Anthropic.

-- ---------------------------------------------------------------------------------------------
-- DATA-23: every row so far accepted a notice that named Anthropic. The default stays, because the
-- data-only backups made before this migration have no such column.
-- An identifier, not a closed list: a new provider needs no migration, and no text fits in it.
-- ---------------------------------------------------------------------------------------------
alter table public.ai_notices
  add column provider text not null default 'anthropic',
  add constraint ai_notices_provider_check check (provider ~ '^[a-z][a-z0-9_]{0,29}$');

comment on column public.ai_notices.provider is
  'The AI provider the accepted notice named (DGN-57).';

-- ---------------------------------------------------------------------------------------------
-- DGN-31: Continue. Accepting twice keeps the first time; accepting for another provider replaces
-- the provider and the time, so a try that is running for the old one stops (check_weekly_summary).
-- ---------------------------------------------------------------------------------------------
drop function public.accept_ai_notice(text);
create function public.accept_ai_notice(p_feature text, p_provider text default 'anthropic')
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
  -- The same rule as ai_notices.provider.
  if p_provider is null or p_provider !~ '^[a-z][a-z0-9_]{0,29}$' then
    raise exception 'INVALID_PROVIDER' using errcode = '22023';
  end if;
  insert into public.ai_notices as n (user_id, feature, provider)
  values (caller, p_feature, p_provider)
  on conflict (user_id, feature) do update
  set provider = excluded.provider, accepted_at = clock_timestamp()
  where n.provider <> excluded.provider;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- DGN-30, DGN-57: the claim of 20261227100000_weekly_summary.sql. Only the notice check is new: the
-- notice must be accepted for the provider that will get the numbers. The rest is unchanged.
-- ---------------------------------------------------------------------------------------------

-- Takes the user's claim. `outcome`: `ok` (claim_id set), or, with nothing written,
--   `no_account`: the account does not exist (any more);
--   `notice`: the notice is not accepted for this provider (DGN-31, DGN-57);
--   `busy`: another try is running;
--   `not_due`: a paragraph was written in the last 7 days, stored or not;
--   `retry_wait`: the last try failed, or never ended, less than 60 minutes ago.
-- next_at says when the last three end.
drop function public.begin_weekly_summary(uuid);
create function public.begin_weekly_summary(p_user_id uuid, p_provider text default 'anthropic')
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
  if p_user_id is null or p_provider is null then
    raise exception 'INVALID_ARGUMENT' using errcode = '22023', detail = 'user and provider are required';
  end if;
  if not private.lock_account(p_user_id) then
    return query select 'no_account', null::uuid, null::timestamptz;
    return;
  end if;
  v_now := clock_timestamp();

  select b.* into v_basis
  from private.weekly_summary_basis(p_user_id) b
  where exists (
    select 1 from public.ai_notices n
    where n.user_id = p_user_id and n.feature = 'weekly_summary' and n.provider = p_provider
  );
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

-- Dropping a function drops its grants: name every role again (Supabase's default privileges).
revoke all on function public.accept_ai_notice(text, text) from public, anon, service_role;
grant execute on function public.accept_ai_notice(text, text) to authenticated;
revoke all on function public.begin_weekly_summary(uuid, text) from public, anon, authenticated;
grant execute on function public.begin_weekly_summary(uuid, text) to service_role;
