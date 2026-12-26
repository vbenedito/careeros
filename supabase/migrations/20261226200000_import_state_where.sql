-- WHERE on the updates of the import state (#387). Supabase loads `safeupdate` for API connections: it
-- refuses an UPDATE or DELETE without WHERE (SQLSTATE 21000), inside functions too, so every import
-- failed through the API. The three functions of 20261226100000_diagnosis.sql are repeated with one
-- change each, `where id`: the table has exactly one row, with id = true. Same signatures,
-- so `create or replace` keeps their owner, grants and comments.

create or replace function public.begin_leetcode_import(p_user_id uuid)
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

  update private.leetcode_import_state set in_flight_since = now(), claim_id = v_claim
  where id;
  insert into private.leetcode_import_attempts (user_id, claim_id) values (p_user_id, v_claim);
  return query select 'ok', v_claim, v_username, null::timestamptz;
end;
$$;

create or replace function private.end_leetcode_claim(p_user_id uuid, p_claim_id uuid)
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
  update private.leetcode_import_state set in_flight_since = null, claim_id = null
  where id;
  return case when v_voided then 'void' else 'current' end;
end;
$$;

create or replace function public.fail_leetcode_import(p_user_id uuid, p_claim_id uuid, p_blocked boolean)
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
    update private.leetcode_import_state set paused_until = now() + interval '24 hours'
    where id;
  end if;
  return v_freed;
end;
$$;
