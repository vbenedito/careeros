-- When the signed-in user may import from LeetCode again (#325). Spec: specs/v0/04-data-model.md
-- DATA-20; specs/v2/01-diagnosis.md DGN-05.
--
-- The cooldown record is private, so after Remove and Save nothing else tells the Settings card
-- when the cooldown ends. The same rules, in the same order, as public.begin_leetcode_import.
-- A read: no per-user lock, and no row is deleted.
create function public.get_leetcode_next_import()
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_next timestamptz;
begin
  if caller is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'PT401';
  end if;

  -- LEETCODE_IMPORT_COOLDOWN_H
  select c.last_import_at + interval '24 hours' into v_next
  from private.leetcode_import_cooldowns c where c.user_id = caller;
  if v_next > now() then
    return v_next;
  end if;

  -- LEETCODE_IMPORT_ATTEMPTS_MAX: the 5th newest attempt of the last 24 hours must age out. begin
  -- deletes older rows before it counts; this read filters them. No 5th row leaves v_next null.
  select a.created_at + interval '24 hours' into v_next
  from private.leetcode_import_attempts a
  where a.user_id = caller and a.created_at > now() - interval '24 hours'
  order by a.created_at desc
  offset 5 - 1 limit 1;
  return v_next;
end;
$$;

revoke all on function public.get_leetcode_next_import() from public, anon, service_role;
grant execute on function public.get_leetcode_next_import() to authenticated;

comment on function public.get_leetcode_next_import() is
  'The time from which auth.uid() may import from LeetCode again (cooldown, then attempts), or '
  'null when it may now (DATA-20, DGN-05). It says nothing about the service-wide pause or the busy '
  'slot: that is state of the whole service, not of the account. authenticated only.';
