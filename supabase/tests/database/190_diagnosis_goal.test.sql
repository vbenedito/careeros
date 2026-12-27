-- Diagnosis goal (#391): DGN-49, DATA-13, run as real roles.
-- account_settings.diagnosis_goal, written only by set_diagnosis_goal.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

select tests.create_user('mia');
select tests.create_user('noah');
select tests.create_user('olga');

-- =============================================================================================
-- Shape, check and grants
-- =============================================================================================
select columns_are('public', 'account_settings',
  array['user_id', 'track_problems', 'updated_at', 'diagnosis_goal'],
  'DATA-13 account_settings has these columns only');
select col_type_is('public', 'account_settings', 'diagnosis_goal', 'smallint',
  'DATA-13 the goal is a smallint');
select col_not_null('public', 'account_settings', 'diagnosis_goal', 'DATA-13 the goal is not null');
select col_default_is('public', 'account_settings', 'diagnosis_goal', '30', 'DGN-49 the default goal is 30');
select throws_ok(
  format('insert into public.account_settings (user_id, diagnosis_goal) values (%L, %s)',
         tests.user_id('olga'), g),
  '23514', null, 'DATA-13 DGN-49 the column refuses ' || g)
from unnest(array[9, 101]) as g;
select is_definer('public', 'set_diagnosis_goal', array['integer'],
  'DATA-13 set_diagnosis_goal is SECURITY DEFINER');
select ok(
  (select 'search_path=""' = any(proconfig) from pg_proc
   where oid = 'public.set_diagnosis_goal(integer)'::regprocedure),
  'DATA-13 set_diagnosis_goal pins an empty search_path');
select is(
  array(
    select r.name from (values ('anon'), ('authenticated'), ('public'), ('service_role')) as r(name)
    where has_function_privilege(r.name, 'public.set_diagnosis_goal(integer)', 'execute')),
  array['authenticated'], 'DATA-13 SEC-07 only authenticated can call set_diagnosis_goal');

-- =============================================================================================
-- Who is refused
-- =============================================================================================
select tests.authenticate_as_anon();
select throws_ok($$ select public.set_diagnosis_goal(30) $$, '42501', null,
  'DATA-13 a request without a session cannot set a goal');
select tests.clear_authentication();
reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', tests.user_id('mia'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
set local role authenticated;
select throws_ok($$ select public.set_diagnosis_goal(30) $$, 'PT401', 'NOT_AUTHENTICATED',
  'DATA-13 an anonymous sign-in is refused');
reset role;
select tests.clear_authentication();

-- =============================================================================================
-- DGN-49: the user's own goal
-- =============================================================================================
select tests.authenticate_as(tests.user_id('mia'));
select throws_ok(format('select public.set_diagnosis_goal(%L)', g), '22023', 'INVALID_GOAL',
  'DGN-49 refused, without the value in the message: ' || coalesce(g::text, 'null'))
from unnest(array[null, -1, 9, 101, 100000]) as g;
select is((select count(*)::int from public.account_settings), 0, 'DGN-49 a refused goal writes no row');

select public.set_diagnosis_goal(10);
select results_eq(
  $$ select diagnosis_goal::int, track_problems from public.account_settings $$,
  $$ values (10, false) $$,
  'DGN-49 PRB-01 a new row has the goal and tracking off, as with no row');
select public.set_diagnosis_goal(100);
select is((select diagnosis_goal::int from public.account_settings), 100, 'DGN-49 the goal changes');

select public.set_problem_tracking(true, false);
select is((select diagnosis_goal::int from public.account_settings), 100,
  'DGN-49 DATA-17 turning tracking on keeps the goal');
select public.set_diagnosis_goal(50);
select is((select track_problems from public.account_settings), true,
  'DGN-49 DATA-13 setting the goal keeps tracking on');
select public.set_problem_tracking(false, true);
select results_eq(
  $$ select diagnosis_goal::int, track_problems from public.account_settings $$,
  $$ values (50, false) $$,
  'DGN-49 DATA-17 turning tracking off and deleting history keeps the goal');
select throws_ok($$ update public.account_settings set diagnosis_goal = 20 $$, '42501', null,
  'DATA-13 a client cannot write the goal directly');
select tests.clear_authentication();
reset role;

select tests.authenticate_as(tests.user_id('noah'));
select is((select count(*)::int from public.account_settings), 0,
  'DATA-13 SEC-07 another user does not see the row');
select public.set_diagnosis_goal(20);
select tests.clear_authentication();
reset role;
select is(
  (select diagnosis_goal::int from public.account_settings where user_id = tests.user_id('mia')), 50,
  'DATA-13 SEC-07 one user''s goal never changes another''s');

-- A session can outlive its account until the token expires.
delete from auth.users where id = tests.user_id('mia');
select is(
  (select count(*)::int from public.account_settings where user_id = tests.user_id('mia')), 0,
  'DATA-12 the goal is deleted with the account');
select tests.authenticate_as(tests.user_id('mia'));
select throws_ok($$ select public.set_diagnosis_goal(30) $$, 'PT401', 'NOT_AUTHENTICATED',
  'DATA-12 a session of a deleted account is refused');
select tests.clear_authentication();
reset role;

select * from finish();
rollback;
