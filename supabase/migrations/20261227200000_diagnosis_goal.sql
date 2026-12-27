-- Own topic targets and a personal goal for the diagnosis (#391). Spec: specs/v0/04-data-model.md
-- DATA-13, DATA-19; specs/v2/01-diagnosis.md DGN-22, DGN-49.

-- ---------------------------------------------------------------------------------------------
-- DATA-19: CareerOS does not use the NeetCode lists (V6). The columns stay for now, unused: a drop
-- comes in a later migration, once no deployed code reads them (docs/process/release.md).
-- ---------------------------------------------------------------------------------------------
comment on table public.problem_catalog is
  'LeetCode problem catalog (DATA-19): id, slug, difficulty, topic tags and paid flag. No problem '
  'text. neetcode_150, neetcode_250 and neetcode_slug are unused and removed by the next '
  'migration. Loaded and changed only by migrations (DGN-17).';

-- ---------------------------------------------------------------------------------------------
-- DATA-13, DGN-49: the goal, in solved problems per core topic. No row means 30.
-- ---------------------------------------------------------------------------------------------
alter table public.account_settings
  add column diagnosis_goal smallint not null default 30,
  add constraint account_settings_diagnosis_goal_check check (diagnosis_goal between 10 and 100);

comment on table public.account_settings is
  'One row per user (DATA-13). No row means problem tracking is off and the diagnosis goal is 30. '
  'Written only by set_problem_tracking and set_diagnosis_goal.';

-- A new row keeps track_problems off, the same as no row; an existing row keeps its value.
create function public.set_diagnosis_goal(p_goal integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := private.lock_caller();
begin
  -- DGN_GOAL_MIN, DGN_GOAL_MAX. The error never repeats the value.
  if p_goal is null or p_goal < 10 or p_goal > 100 then
    raise exception 'INVALID_GOAL' using errcode = '22023';
  end if;
  insert into public.account_settings (user_id, diagnosis_goal)
  values (caller, p_goal)
  on conflict (user_id) do update set diagnosis_goal = excluded.diagnosis_goal;
end;
$$;

revoke all on function public.set_diagnosis_goal(integer) from public, anon, service_role;
grant execute on function public.set_diagnosis_goal(integer) to authenticated;

comment on function public.set_diagnosis_goal(integer) is
  'Stores the diagnosis goal of auth.uid(), from 10 to 100 (DATA-13, DGN-49).';
