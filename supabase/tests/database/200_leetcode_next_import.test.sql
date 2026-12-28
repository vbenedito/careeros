-- Next LeetCode import time (#325): DGN-05, DATA-20, SEC-07, run as real roles.
-- now() does not move inside a test: time passes by moving the stored times back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

select tests.create_user('pia');
select tests.create_user('quin');

-- =============================================================================================
-- Shape and grants
-- =============================================================================================
select function_returns('public', 'get_leetcode_next_import', array[]::text[],
  'timestamp with time zone', 'DGN-05 get_leetcode_next_import takes no user and returns a time');
select is_definer('public', 'get_leetcode_next_import', array[]::text[],
  'DATA-20 get_leetcode_next_import is SECURITY DEFINER');
select volatility_is('public', 'get_leetcode_next_import', array[]::text[], 'stable',
  'DATA-20 get_leetcode_next_import is a read');
select ok(
  (select 'search_path=""' = any(proconfig) from pg_proc
   where oid = 'public.get_leetcode_next_import()'::regprocedure),
  'SEC-07 get_leetcode_next_import pins an empty search_path');
select is(
  array(
    select r.name from (values ('anon'), ('authenticated'), ('public'), ('service_role')) as r(name)
    where has_function_privilege(r.name, 'public.get_leetcode_next_import()', 'execute')),
  array['authenticated'], 'DATA-20 SEC-07 only authenticated can call get_leetcode_next_import');

-- =============================================================================================
-- Who is refused
-- =============================================================================================
select tests.authenticate_as_anon();
select throws_ok($$ select public.get_leetcode_next_import() $$, '42501', null,
  'SEC-07 a request without a session is refused');
select tests.clear_authentication();
reset role;

set local role service_role;
select throws_ok($$ select public.get_leetcode_next_import() $$, '42501', null,
  'SEC-07 service_role cannot call it');
reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', tests.user_id('pia'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
set local role authenticated;
select throws_ok($$ select public.get_leetcode_next_import() $$, 'PT401', 'NOT_AUTHENTICATED',
  'SEC-07 an anonymous sign-in is refused');
select set_config('request.jwt.claims', '{}', true);
select throws_ok($$ select public.get_leetcode_next_import() $$, 'PT401', 'NOT_AUTHENTICATED',
  'SEC-07 a session without a user is refused');
reset role;

-- =============================================================================================
-- DGN-05: the cooldown
-- =============================================================================================
select tests.authenticate_as(tests.user_id('pia'));
select is(public.get_leetcode_next_import(), null, 'DGN-05 a new account may import now');
select tests.clear_authentication();
reset role;

insert into private.leetcode_import_cooldowns (user_id, last_import_at)
values (tests.user_id('pia'), now() - interval '1 hour');
select tests.authenticate_as(tests.user_id('pia'));
select is(public.get_leetcode_next_import(), now() + interval '23 hours',
  'DGN-05 after an import: 24 hours from that import');
select public.save_leetcode_username('pia');
select public.remove_leetcode_username();
select is(public.get_leetcode_next_import(), now() + interval '23 hours',
  'DGN-05 DATA-20 the cooldown is still told after Remove, with no username saved');
select tests.clear_authentication();
reset role;

select tests.authenticate_as(tests.user_id('quin'));
select is(public.get_leetcode_next_import(), null,
  'SEC-07 DATA-20 the cooldown of another user is not seen');
select tests.clear_authentication();
reset role;

update private.leetcode_import_cooldowns set last_import_at = now() - interval '24 hours'
where user_id = tests.user_id('pia');
select tests.authenticate_as(tests.user_id('pia'));
select is(public.get_leetcode_next_import(), null, 'DGN-05 the cooldown ends after 24 hours');
select tests.clear_authentication();
reset role;

-- =============================================================================================
-- DGN-05: 5 attempts per rolling 24 hours
-- =============================================================================================
-- Four recent attempts and two too old to count.
insert into private.leetcode_import_attempts (user_id, created_at)
select tests.user_id('pia'), now() - h * interval '1 hour' from unnest(array[1, 2, 3, 4, 24, 30]) as h;
select tests.authenticate_as(tests.user_id('pia'));
select is(public.get_leetcode_next_import(), null,
  'DGN-05 four attempts in 24 hours, older ones ignored: may import now');
select tests.clear_authentication();
reset role;

insert into private.leetcode_import_attempts (user_id, created_at)
select tests.user_id('pia'), now() - h * interval '1 hour' from unnest(array[5, 6]) as h;
select tests.authenticate_as(tests.user_id('pia'));
select is(public.get_leetcode_next_import(), now() + interval '19 hours',
  'DGN-05 the 5th newest attempt of the last 24 hours must age out');
select tests.clear_authentication();
reset role;
select tests.authenticate_as(tests.user_id('quin'));
select is(public.get_leetcode_next_import(), null,
  'SEC-07 DATA-20 the attempts of another user are not counted');
select tests.clear_authentication();
reset role;

-- The cooldown is checked first, as in begin_leetcode_import, also when the attempts end later.
update private.leetcode_import_cooldowns set last_import_at = now() - interval '23 hours'
where user_id = tests.user_id('pia');
select tests.authenticate_as(tests.user_id('pia'));
select is(public.get_leetcode_next_import(), now() + interval '1 hour',
  'DGN-05 a running cooldown wins over the attempts');
select tests.clear_authentication();
reset role;

-- The pause and the slot belong to the whole service: they do not change the answer.
delete from private.leetcode_import_cooldowns;
delete from private.leetcode_import_attempts;
update private.leetcode_import_state
set paused_until = now() + interval '24 hours', in_flight_since = now(), claim_id = gen_random_uuid()
where id;
select tests.authenticate_as(tests.user_id('pia'));
select is(public.get_leetcode_next_import(), null,
  'DGN-05 DATA-20 the service-wide pause and the busy slot are not told');
select tests.clear_authentication();
reset role;

select * from finish();
rollback;
