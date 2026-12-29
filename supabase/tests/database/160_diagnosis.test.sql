-- v2.0 diagnosis tables and import bookkeeping (#320): DATA-20..25, DGN-01..10, DGN-29..31, DGN-36,
-- DGN-41, DGN-42. The import functions run as service_role, the others as the signed-in user.
-- now() does not move inside a test: time passes by moving the stored times back.
-- Real parallel sessions cannot be tested here; the locks, also against an account deletion, were
-- tried with two sessions (PR of #320).
begin;
create extension if not exists pgtap with schema extensions;
select plan(201);

select tests.create_user('ana');
select tests.create_user('ben');
-- service_role calls the helpers in this file only (rolled back).
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

-- =============================================================================================
-- Shape. The column lists are exact: a slug, a title or a prompt column would fail here (DGN-10,
-- DGN-42).
-- =============================================================================================
select columns_are('public', 'leetcode_profiles',
  array['user_id', 'username', 'solved_easy', 'solved_medium', 'solved_hard', 'solved_all',
        'imported_at', 'created_at'],
  'DATA-20 DGN-10 leetcode_profiles holds the username, four counts and two times only');
select columns_are('public', 'leetcode_topic_counts',
  array['user_id', 'topic_slug', 'solved', 'last_accepted_at'],
  'DATA-21 DGN-10 leetcode_topic_counts holds no problem slug, title or submission id');
select columns_are('public', 'diagnosis_summaries',
  array['user_id', 'paragraph', 'model', 'created_at', 'last_failed_at'],
  'DATA-22 diagnosis_summaries columns');
select columns_are('public', 'ai_notices', array['user_id', 'feature', 'accepted_at', 'provider'],
  'DATA-23 ai_notices columns');
select columns_are('public', 'ai_calls',
  array['id', 'user_id', 'task', 'model', 'input_tokens', 'output_tokens', 'latency_ms', 'status',
        'created_at'],
  'DATA-24 DGN-42 ai_calls holds no prompt, input or output');
select columns_are('private', 'leetcode_import_attempts', array['user_id', 'created_at', 'claim_id', 'voided'],
  'DATA-20 the attempt rows hold no username');
select columns_are('private', 'leetcode_import_cooldowns', array['user_id', 'last_import_at'],
  'DATA-20 DGN-05 the cooldown row holds no username and no imported data');
select columns_are('private', 'leetcode_import_state',
  array['id', 'in_flight_since', 'claim_id', 'paused_until'],
  'DATA-20 DATA-12 the service-wide import row has no user column');
select col_is_pk('public', 'leetcode_profiles', 'user_id', 'DATA-20 one username per account');
select col_is_pk('public', 'leetcode_topic_counts', array['user_id', 'topic_slug'],
  'DATA-21 one row per user and topic');
select col_is_pk('public', 'diagnosis_summaries', 'user_id', 'DATA-22 one paragraph per user');
select col_is_pk('public', 'ai_notices', array['user_id', 'feature'],
  'DATA-23 one notice per user and feature');
select is((select count(*)::int from private.leetcode_import_state), 1,
  'DATA-20 the migration creates the one service-wide row');
select throws_ok($$ insert into private.leetcode_import_state (id) values (true) $$,
  '23505', null, 'DATA-20 a second service-wide row is refused');
select throws_ok($$ insert into private.leetcode_import_state (id) values (false) $$,
  '23514', null, 'DATA-20 a second service-wide row with another key is refused');

-- Checks (the RPCs refuse first; these hold for any writer).
select throws_ok(
  $$ insert into public.leetcode_profiles (user_id, username) values (tests.user_id('ana'), 'a b') $$,
  '23514', null, 'DATA-20 the username matches the pattern');
select throws_ok(
  $$ insert into public.leetcode_profiles (user_id, username, solved_easy)
     values (tests.user_id('ana'), 'ana', 1) $$,
  '23514', null, 'DATA-20 a half-written import is refused');
select throws_ok(
  $$ insert into public.leetcode_topic_counts (user_id, topic_slug, solved)
     values (tests.user_id('ana'), 'array', -1) $$,
  '23514', null, 'DATA-21 a solved count is not negative');
select lives_ok(
  $$ insert into public.diagnosis_summaries (user_id, last_failed_at) values (tests.user_id('ana'), now()) $$,
  'DATA-22 DGN-30 a failed first try is stored without a paragraph');
select lives_ok(
  $$ update public.diagnosis_summaries set paragraph = repeat('é', 600), model = 'm', created_at = now()
     where user_id = tests.user_id('ana') $$,
  'DATA-22 DGN-33 a paragraph of 600 characters is stored next to the last failure');
select throws_ok(
  $$ update public.diagnosis_summaries set paragraph = repeat('a', 601) $$,
  '23514', null, 'DATA-22 DGN-33 a paragraph of 601 characters is refused');
select throws_ok($$ update public.diagnosis_summaries set paragraph = '' $$,
  '23514', null, 'DATA-22 DGN-33 an empty paragraph is refused');
select throws_ok($$ update public.diagnosis_summaries set created_at = null $$,
  '23514', null, 'DATA-22 DGN-29 a paragraph always has its creation time');
select throws_ok(
  $$ insert into public.diagnosis_summaries (user_id) values (tests.user_id('ben')) $$,
  '23514', null, 'DATA-22 a row with neither a paragraph nor a failure is refused');
delete from public.diagnosis_summaries;
select throws_ok(
  $$ insert into public.ai_notices (user_id, feature) values (tests.user_id('ana'), 'code_review') $$,
  '23514', null, 'DATA-23 only weekly_summary exists in v2.0');

-- =============================================================================================
-- Grants (SEC-07)
-- =============================================================================================
select ok(
  (select bool_and(relrowsecurity and relforcerowsecurity) from pg_class
   where oid in ('public.leetcode_profiles'::regclass, 'public.leetcode_topic_counts'::regclass,
                 'public.diagnosis_summaries'::regclass, 'public.ai_notices'::regclass,
                 'public.ai_calls'::regclass, 'private.leetcode_import_attempts'::regclass,
                 'private.leetcode_import_cooldowns'::regclass, 'private.leetcode_import_state'::regclass)),
  'DATA-20 DATA-24 SEC-07 RLS is enabled and forced on every new table');
select table_privs_are('public', t, 'authenticated', array['SELECT'],
  'DATA-20 SEC-07 authenticated: SELECT only on ' || t)
from unnest(array['leetcode_profiles', 'leetcode_topic_counts', 'diagnosis_summaries', 'ai_notices']) as t;
select table_privs_are('public', 'ai_calls', 'authenticated', array[]::text[],
  'DATA-24 authenticated: nothing on ai_calls');
select table_privs_are('public', t, 'anon', array[]::text[], 'DATA-20 SEC-07 anon: nothing on ' || t)
from unnest(array['leetcode_profiles', 'leetcode_topic_counts', 'diagnosis_summaries', 'ai_notices',
                  'ai_calls']) as t;
select table_privs_are('public', 'ai_calls', 'service_role', array['INSERT', 'SELECT'],
  'DATA-24 DGN-42 service_role adds and reads calls, and cannot change or delete them');
select table_privs_are('public', t, 'service_role', array[]::text[],
  'DATA-20 SEC-07 service_role has no direct access to ' || t)
from unnest(array['leetcode_profiles', 'leetcode_topic_counts', 'diagnosis_summaries', 'ai_notices']) as t;
select policies_are('public', t, array[t || '_select_own', t || '_no_anonymous'],
  'DATA-20 SEC-07 ' || t || ' has the owner policy and the anonymous guard only')
from unnest(array['leetcode_profiles', 'leetcode_topic_counts', 'diagnosis_summaries', 'ai_notices']) as t;
select policies_are('public', 'ai_calls', array[]::text[], 'DATA-24 ai_calls has no client policy');

select function_privs_are('public', f.name, f.args, 'authenticated', array['EXECUTE'],
  'DATA-20 SEC-07 authenticated can call ' || f.name)
from (values ('save_leetcode_username', array['text']), ('remove_leetcode_username', array[]::text[]),
             ('accept_ai_notice', array['text', 'text']), ('turn_off_weekly_summary', array[]::text[]),
             ('get_problem_last_days', array['text']),
             ('get_leetcode_next_import', array[]::text[])) as f(name, args);
select is(
  array(
    select p.proname || ':' || r.name from pg_proc p
    cross join (values ('anon'), ('service_role'), ('public')) as r(name)
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('save_leetcode_username', 'remove_leetcode_username', 'accept_ai_notice',
                        'turn_off_weekly_summary', 'get_problem_last_days', 'get_leetcode_next_import')
      and has_function_privilege(r.name, p.oid, 'execute')
    order by 1),
  '{}'::text[], 'DATA-20 DATA-25 SEC-07 nobody but authenticated can call the user functions');
select is(
  array(
    select p.proname || ':' || r.name from pg_proc p
    cross join (values ('anon'), ('authenticated'), ('public'), ('service_role')) as r(name)
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('begin_leetcode_import', 'finish_leetcode_import', 'fail_leetcode_import',
                        'get_ai_usage_since')
      and has_function_privilege(r.name, p.oid, 'execute')
    order by 1),
  array['begin_leetcode_import:service_role', 'fail_leetcode_import:service_role',
        'finish_leetcode_import:service_role', 'get_ai_usage_since:service_role'],
  'DGN-06 DGN-08 DGN-41 only service_role can call the import and usage functions');
select is(
  array(
    select p.proname::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace and not p.prosecdef
      and p.proname in ('save_leetcode_username', 'remove_leetcode_username', 'accept_ai_notice',
        'turn_off_weekly_summary', 'get_problem_last_days', 'begin_leetcode_import',
        'finish_leetcode_import', 'fail_leetcode_import', 'get_ai_usage_since',
        'get_leetcode_next_import')
    order by 1),
  array['get_ai_usage_since', 'get_problem_last_days'],
  'DATA-20 DATA-25 the write functions are SECURITY DEFINER, the two reads are SECURITY INVOKER');

-- =============================================================================================
-- Who is refused
-- =============================================================================================
select tests.authenticate_as_anon();
select throws_ok($$ select public.save_leetcode_username('ana') $$, '42501', null,
  'DGN-01 a request without a session cannot save a username');
select throws_ok($$ select * from public.leetcode_profiles $$, '42501', null,
  'DATA-20 a request without a session reads nothing');
select tests.clear_authentication();
reset role;

select tests.authenticate_as(tests.user_id('ana'));
select set_config('request.jwt.claims',
  json_build_object('sub', tests.user_id('ana'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select throws_ok(q, 'PT401', 'NOT_AUTHENTICATED', 'DATA-20 SEC-07 an anonymous sign-in is refused: ' || q)
from unnest(array[
  $$ select public.save_leetcode_username('ana') $$, $$ select public.remove_leetcode_username() $$,
  $$ select public.accept_ai_notice('weekly_summary') $$, $$ select public.turn_off_weekly_summary() $$
]) as q;
select tests.clear_authentication();
reset role;

-- =============================================================================================
-- DGN-01, DGN-03: save the username
-- =============================================================================================
select tests.authenticate_as(tests.user_id('ana'));
select throws_ok(format('select public.save_leetcode_username(%L)', u), '22023', 'INVALID_USERNAME',
  'DGN-01 a username outside the pattern or longer than 30 is refused: ' || coalesce(quote_literal(u), 'null'))
from unnest(array[null, '', 'a b', 'a/b', 'josé', E'ana\n', repeat('a', 31)]) as u;
select lives_ok($$ select public.save_leetcode_username(repeat('a', 30)) $$,
  'DGN-01 a username of 30 characters is saved');
select lives_ok($$ select public.save_leetcode_username('Ana_1-x') $$, 'DGN-01 another username is saved');
select results_eq(
  $$ select username, solved_all, imported_at from public.leetcode_profiles $$,
  $$ values ('Ana_1-x', null::int, null::timestamptz) $$,
  'DGN-01 the owner reads the username, with no counts yet');
select throws_ok($$ update public.leetcode_profiles set solved_all = 1 $$, '42501', null,
  'DATA-20 the owner cannot write the counts');
select throws_ok($$ select * from public.begin_leetcode_import(tests.user_id('ana')) $$, '42501', null,
  'DGN-06 a signed-in user cannot take the import slot');
select throws_ok($$ select public.fail_leetcode_import(tests.user_id('ana'), gen_random_uuid(), true) $$,
  '42501', null, 'DGN-08 a signed-in user cannot pause the imports of everybody');
select throws_ok($$ select * from public.ai_calls $$, '42501', null,
  'DATA-24 a signed-in user cannot read AI calls');
select throws_ok($$ select * from public.get_ai_usage_since(now()) $$, '42501', null,
  'DGN-41 a signed-in user cannot read the usage');
select tests.clear_authentication();
reset role;
select tests.authenticate_as(tests.user_id('ben'));
select public.save_leetcode_username('ben');
select tests.clear_authentication();
reset role;

-- =============================================================================================
-- DGN-05, DGN-06: begin
-- =============================================================================================
create temp table claims (name text primary key, id uuid) on commit drop;
grant all on claims to service_role;

set local role service_role;
select throws_ok($$ select * from public.begin_leetcode_import(null) $$, '22023', 'INVALID_ARGUMENT',
  'DGN-05 begin needs a user');
select results_eq(
  $$ select outcome, claim_id, username, next_allowed_at from public.begin_leetcode_import(gen_random_uuid()) $$,
  $$ values ('no_username', null::uuid, null::text, null::timestamptz) $$,
  'DGN-04 no import without a username');
select results_eq(
  $$ with b as (select * from public.begin_leetcode_import(tests.user_id('ana'))),
          c as (insert into claims select 'ana1', claim_id from b returning id)
     select outcome, claim_id is not null, username, next_allowed_at from b cross join c $$,
  $$ values ('ok', true, 'Ana_1-x', null::timestamptz) $$,
  'DGN-05 begin gives a claim and the username');
select results_eq(
  $$ select outcome, claim_id, username, next_allowed_at from public.begin_leetcode_import(tests.user_id('ben')) $$,
  $$ values ('busy', null::uuid, null::text, now() + interval '60 seconds') $$,
  'DGN-06 a second user is told busy while one import is in flight');
select is((select outcome from public.begin_leetcode_import(tests.user_id('ana'))), 'busy',
  'DGN-06 the same user is told busy too');
reset role;
select results_eq(
  $$ select user_id, count(*)::int from private.leetcode_import_attempts group by 1 $$,
  $$ values (tests.user_id('ana'), 1) $$,
  'DGN-05 DGN-06 only ok records an attempt: busy does not count');

-- =============================================================================================
-- DGN-09, DGN-10: finish refuses a bad input and stores nothing
-- =============================================================================================
set local role service_role;
select throws_ok(
  format('select public.finish_leetcode_import(%L, %L, 1, 1, 1, 3, %L)',
         tests.user_id('ana'), (select id from claims), t.input),
  '22023', 'INVALID_TOPICS', 'DGN-09 DGN-10 finish refuses ' || t.what)
from (values
  ('null topics', null),
  ('an object instead of an array', '{}'),
  ('an element that is not an object', '[1]'),
  ('a missing key', '[{"topic_slug":"array","solved":1}]'),
  ('an extra key (a title)', '[{"topic_slug":"array","solved":1,"last_accepted_at":null,"title":"x"}]'),
  ('a wrong slug', '[{"topic_slug":"Hash Table","solved":1,"last_accepted_at":null}]'),
  ('a slug that is not text', '[{"topic_slug":null,"solved":1,"last_accepted_at":null}]'),
  ('a negative count', '[{"topic_slug":"array","solved":-1,"last_accepted_at":null}]'),
  ('a fraction', '[{"topic_slug":"array","solved":1.5,"last_accepted_at":null}]'),
  ('a count as text', '[{"topic_slug":"array","solved":"1","last_accepted_at":null}]'),
  ('a date without a time', '[{"topic_slug":"array","solved":1,"last_accepted_at":"2026-12-01"}]'),
  ('an impossible date', '[{"topic_slug":"array","solved":1,"last_accepted_at":"2026-13-41T00:00:00Z"}]'),
  ('a topic twice', '[{"topic_slug":"array","solved":1,"last_accepted_at":null},{"topic_slug":"array","solved":2,"last_accepted_at":null}]')
) as t(what, input);
select throws_ok(
  format('select public.finish_leetcode_import(%L, %L, 1, 1, 1, 3, %L)', tests.user_id('ana'),
    (select id from claims),
    (select jsonb_agg(jsonb_build_object('topic_slug', 't' || n, 'solved', 1, 'last_accepted_at', null))
     from generate_series(1, 201) as n)),
  '22023', 'INVALID_TOPICS', 'DGN-09 finish refuses more than 200 topics');
select throws_ok(
  format('select public.finish_leetcode_import(%L, %L, %s, 3, ''[]'')', tests.user_id('ana'), (select id from claims), c),
  '22023', 'INVALID_ARGUMENT', 'DGN-09 finish refuses the counts ' || c)
from unnest(array['null, 1, 1', '1, -1, 1']) as c;

-- A claim that is not the current one stores nothing and does not free the slot.
select is(public.finish_leetcode_import(tests.user_id('ana'), gen_random_uuid(), 1, 1, 1, 3, '[]'), false,
  'DGN-06 finish with an unknown claim returns false');
select is(public.fail_leetcode_import(tests.user_id('ana'), gen_random_uuid(), false), false,
  'DGN-06 fail with an unknown claim returns false');
select is((select outcome from public.begin_leetcode_import(tests.user_id('ben'))), 'busy',
  'DGN-06 an unknown claim does not free the slot');

-- =============================================================================================
-- DGN-10: finish stores counts and topics
-- =============================================================================================
select is(
  public.finish_leetcode_import(tests.user_id('ana'), (select id from claims), 40, 20, 3, 63,
    '[{"topic_slug":"array","solved":60,"last_accepted_at":"2026-12-20T10:00:00.000Z"},
      {"topic_slug":"graph","solved":3,"last_accepted_at":null}]'),
  true, 'DGN-10 finish stores the import');
select is(
  public.finish_leetcode_import(tests.user_id('ana'), (select id from claims), 1, 1, 1, 3, '[]'),
  false, 'DGN-10 the same claim cannot be used twice');
select results_eq(
  $$ select outcome, next_allowed_at from public.begin_leetcode_import(tests.user_id('ana')) $$,
  $$ values ('cooldown', now() + interval '24 hours') $$,
  'DGN-05 the next import waits 24 hours after a success');
reset role;

select tests.authenticate_as(tests.user_id('ana'));
select results_eq(
  $$ select solved_easy, solved_medium, solved_hard, solved_all, imported_at from public.leetcode_profiles $$,
  $$ values (40, 20, 3, 63, now()) $$, 'DATA-20 DGN-10 the owner reads the four counts and the import time');
select results_eq(
  $$ select topic_slug, solved, last_accepted_at from public.leetcode_topic_counts order by 1 $$,
  $$ values ('array', 60, '2026-12-20 10:00:00+00'::timestamptz), ('graph', 3, null) $$,
  'DATA-21 DGN-10 the owner reads the topics with their dates');
-- DGN-03: the same username again changes nothing.
select public.save_leetcode_username('Ana_1-x');
select is((select solved_all from public.leetcode_profiles), 63,
  'DGN-03 saving the same username again keeps the counts');
select is((select count(*)::int from public.leetcode_topic_counts), 2,
  'DGN-03 saving the same username again keeps the topics');
select public.accept_ai_notice('weekly_summary');
select tests.clear_authentication();
reset role;
insert into public.diagnosis_summaries (user_id, paragraph, model, created_at)
values (tests.user_id('ana'), 'Focus on graphs.', 'm', now()),
       (tests.user_id('ben'), 'Focus on arrays.', 'm', now());

-- Isolation.
select tests.authenticate_as(tests.user_id('ben'));
select results_eq($$ select username from public.leetcode_profiles $$, $$ values ('ben') $$,
  'DATA-20 SEC-07 a user reads only their own username');
select is((select count(*)::int from public.leetcode_topic_counts), 0,
  'DATA-21 SEC-07 a user does not read the topics of another');
select results_eq($$ select paragraph from public.diagnosis_summaries $$, $$ values ('Focus on arrays.') $$,
  'DATA-22 SEC-07 a user reads only their own paragraph');
select is((select count(*)::int from public.ai_notices), 0,
  'DATA-23 SEC-07 a user does not read the notice of another');
select set_config('request.jwt.claims',
  json_build_object('sub', tests.user_id('ben'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select is(
  (select count(*)::int from public.leetcode_profiles) + (select count(*)::int from public.diagnosis_summaries),
  0, 'DATA-20 DATA-22 an anonymous sign-in reads no row, even its own');
select tests.clear_authentication();
reset role;

-- =============================================================================================
-- DGN-10: a second import replaces the topics; a refused one keeps them (DGN-11)
-- =============================================================================================
update private.leetcode_import_cooldowns set last_import_at = now() - interval '24 hours';
set local role service_role;
insert into claims select 'ana2', claim_id from public.begin_leetcode_import(tests.user_id('ana'));
select isnt((select id from claims where name = 'ana2'), null,
  'DGN-05 the import is allowed again exactly 24 hours after the last success');
select throws_ok(
  format('select public.finish_leetcode_import(%L, %L, 1, 1, 1, 3, ''[{"topic_slug":"tree","solved":1,"last_accepted_at":null},{}]'')',
    tests.user_id('ana'), (select id from claims where name = 'ana2')),
  '22023', 'INVALID_TOPICS', 'DGN-09 one bad topic refuses the whole import');
reset role;
select is((select count(*)::int from public.leetcode_topic_counts where user_id = tests.user_id('ana')), 2,
  'DGN-11 a refused import keeps the last good topics');
set local role service_role;
select is(
  public.finish_leetcode_import(tests.user_id('ana'), (select id from claims where name = 'ana2'), 41, 20, 3, 64,
    '[{"topic_slug":"tree","solved":5,"last_accepted_at":null}]'),
  true, 'DGN-10 the second import is stored');
reset role;
select results_eq(
  $$ select topic_slug, solved from public.leetcode_topic_counts $$, $$ values ('tree', 5) $$,
  'DATA-21 an import replaces every topic row of the user');

-- =============================================================================================
-- DGN-03, DGN-05: change and remove delete the data; cooldown and attempts stay
-- =============================================================================================
select tests.authenticate_as(tests.user_id('ana'));
select public.save_leetcode_username('ana-new');
select tests.clear_authentication();
reset role;
select results_eq(
  $$ select username, solved_all, imported_at from public.leetcode_profiles where user_id = tests.user_id('ana') $$,
  $$ values ('ana-new', null::int, null::timestamptz) $$, 'DGN-03 a changed username has no counts');
select is(
  (select count(*)::int from public.leetcode_topic_counts where user_id = tests.user_id('ana'))
    + (select count(*)::int from public.diagnosis_summaries where user_id = tests.user_id('ana')),
  0, 'DGN-03 DATA-20 changing the username deletes the topics and the paragraph');
select is((select count(*)::int from public.ai_notices where user_id = tests.user_id('ana')), 1,
  'DGN-36 changing the username keeps the notice');
set local role service_role;
select is((select outcome from public.begin_leetcode_import(tests.user_id('ana'))), 'cooldown',
  'DGN-05 the cooldown survives a username change');
reset role;

select tests.authenticate_as(tests.user_id('ana'));
select public.remove_leetcode_username();
select is((select count(*)::int from public.leetcode_profiles), 0, 'DGN-03 Remove deletes the username');
select lives_ok($$ select public.remove_leetcode_username() $$, 'DGN-03 Remove twice is not an error');
select public.save_leetcode_username('ana-new');
select tests.clear_authentication();
reset role;
set local role service_role;
select is((select outcome from public.begin_leetcode_import(tests.user_id('ana'))), 'cooldown',
  'DGN-05 the cooldown survives Remove and a new save');
reset role;
select is((select count(*)::int from private.leetcode_import_attempts where user_id = tests.user_id('ana')), 2,
  'DGN-05 the attempts survive a change and a Remove');
select is(
  (select username || ':' || (select paragraph from public.diagnosis_summaries where user_id = tests.user_id('ben'))
   from public.leetcode_profiles where user_id = tests.user_id('ben')),
  'ben:Focus on arrays.', 'DGN-03 the rows of another user are unchanged');

-- =============================================================================================
-- DGN-05: 5 attempts per rolling 24 hours
-- =============================================================================================
delete from private.leetcode_import_cooldowns;
delete from private.leetcode_import_attempts;
insert into private.leetcode_import_attempts (user_id, created_at)
select tests.user_id('ana'), now() - h * interval '1 hour' from unnest(array[1, 2, 3, 23]) as h;
set local role service_role;
insert into claims select 'ana3', claim_id from public.begin_leetcode_import(tests.user_id('ana'));
select isnt((select id from claims where name = 'ana3'), null, 'DGN-05 the fifth attempt in 24 hours is allowed');
select is(public.fail_leetcode_import(tests.user_id('ana'), (select id from claims where name = 'ana3'), false),
  true, 'DGN-11 a failed import frees the slot');
select results_eq(
  $$ select outcome, next_allowed_at from public.begin_leetcode_import(tests.user_id('ana')) $$,
  $$ values ('attempts', now() + interval '1 hour') $$,
  'DGN-05 the sixth attempt is refused until the oldest one is 24 hours old');
reset role;
update private.leetcode_import_attempts set created_at = now() - interval '24 hours'
where created_at = now() - interval '23 hours';
set local role service_role;
insert into claims select 'ana4', claim_id from public.begin_leetcode_import(tests.user_id('ana'));
select isnt((select id from claims where name = 'ana4'), null,
  'DGN-05 the window rolls: an attempt of 24 hours ago no longer counts');
reset role;
select is((select count(*)::int from private.leetcode_import_attempts where user_id = tests.user_id('ana')), 5,
  'DGN-05 attempts older than the window are deleted');

-- =============================================================================================
-- DGN-06: a crashed import holds the slot for 60 seconds; its late end does not touch the new one
-- =============================================================================================
update private.leetcode_import_state set in_flight_since = now() - interval '59 seconds';
set local role service_role;
select is((select outcome from public.begin_leetcode_import(tests.user_id('ben'))), 'busy',
  'DGN-06 the slot is held for 59 seconds');
reset role;
update private.leetcode_import_state set in_flight_since = now() - interval '60 seconds';
set local role service_role;
insert into claims select 'ben1', claim_id from public.begin_leetcode_import(tests.user_id('ben'));
select isnt((select id from claims where name = 'ben1'), null,
  'DGN-06 after 60 seconds a crashed import no longer blocks the service');
select is(
  public.finish_leetcode_import(tests.user_id('ana'), (select id from claims where name = 'ana4'), 9, 9, 9, 27, '[]'),
  false, 'DGN-06 a late finish of the replaced import returns false');
select is(public.fail_leetcode_import(tests.user_id('ana'), (select id from claims where name = 'ana4'), false),
  false, 'DGN-06 a late failure of the replaced import returns false');
select is((select outcome from public.begin_leetcode_import(tests.user_id('ben'))), 'busy',
  'DGN-06 the replaced import did not free the slot of the new one');
reset role;
select is((select solved_all from public.leetcode_profiles where user_id = tests.user_id('ana')), null,
  'DGN-06 the replaced import stored nothing');

-- =============================================================================================
-- DGN-03: the username is changed, or removed and saved again, while the import runs
-- =============================================================================================
select tests.authenticate_as(tests.user_id('ben'));
select public.save_leetcode_username('ben-new');
select tests.clear_authentication();
reset role;
set local role service_role;
select is(
  public.finish_leetcode_import(tests.user_id('ben'), (select id from claims where name = 'ben1'), 9, 9, 9, 27,
    '[{"topic_slug":"array","solved":9,"last_accepted_at":null}]'),
  false, 'DGN-03 an import of the old username stores nothing after a change');
insert into claims select 'ben2', claim_id from public.begin_leetcode_import(tests.user_id('ben'));
select isnt((select id from claims where name = 'ben2'), null,
  'DGN-05 DGN-06 the slot was freed and no cooldown was written: nothing was imported');
reset role;
select is(
  (select count(*)::int from public.leetcode_topic_counts where user_id = tests.user_id('ben'))
    + (select count(solved_all)::int from public.leetcode_profiles where user_id = tests.user_id('ben')),
  0, 'DGN-03 no count of the old username is stored');
select tests.authenticate_as(tests.user_id('ben'));
select public.remove_leetcode_username();
select public.save_leetcode_username('ben-new');
select tests.clear_authentication();
reset role;
set local role service_role;
select is(
  public.finish_leetcode_import(tests.user_id('ben'), (select id from claims where name = 'ben2'), 9, 9, 9, 27, '[]'),
  false, 'DGN-03 an import stores nothing after Remove, even when the same username is saved again');

-- =============================================================================================
-- DGN-08: a block pauses every import for 24 hours
-- =============================================================================================
insert into claims select 'ben3', claim_id from public.begin_leetcode_import(tests.user_id('ben'));
select is(public.fail_leetcode_import(tests.user_id('ben'), (select id from claims where name = 'ben3'), true),
  true, 'DGN-08 a blocked import frees the slot');
reset role;
delete from private.leetcode_import_attempts;
set local role service_role;
select results_eq(
  $$ select outcome, next_allowed_at from public.begin_leetcode_import(tests.user_id('ana')) $$,
  $$ values ('paused', now() + interval '24 hours') $$, 'DGN-08 a block pauses the imports of every user');
reset role;
select is((select count(*)::int from private.leetcode_import_attempts), 0,
  'DGN-05 DGN-08 a refusal by the pause is not an attempt');
update private.leetcode_import_state set paused_until = now();
set local role service_role;
select is((select outcome from public.begin_leetcode_import(tests.user_id('ana'))), 'ok',
  'DGN-08 the pause ends after 24 hours');
select is(public.fail_leetcode_import(tests.user_id('ben'), (select id from claims where name = 'ben3'), true),
  false, 'DGN-08 a late block of an old import does not free the slot');
select is((select outcome from public.begin_leetcode_import(tests.user_id('ben'))), 'paused',
  'DGN-08 a late block still pauses the service');
reset role;

-- =============================================================================================
-- DGN-31, DGN-36: the notice and the switch
-- =============================================================================================
update public.ai_notices set accepted_at = now() - interval '1 day' where user_id = tests.user_id('ana');
insert into public.diagnosis_summaries (user_id, paragraph, model, created_at)
values (tests.user_id('ana'), 'Focus on trees.', 'm', now());
select tests.authenticate_as(tests.user_id('ben'));
select throws_ok($$ select public.accept_ai_notice('code_review') $$, '22023', 'INVALID_FEATURE',
  'DGN-31 another feature is refused');
select throws_ok($$ select public.accept_ai_notice(null) $$, '22023', 'INVALID_FEATURE',
  'DGN-31 no feature is refused');
select throws_ok($$ select public.accept_ai_notice('weekly_summary', 'Open AI') $$, '22023', 'INVALID_PROVIDER',
  'DGN-57 a provider that is not an identifier is refused');
select throws_ok($$ select public.accept_ai_notice('weekly_summary', null) $$, '22023', 'INVALID_PROVIDER',
  'DGN-57 no provider is refused');
select public.accept_ai_notice('weekly_summary');
select tests.clear_authentication();
reset role;
select tests.authenticate_as(tests.user_id('ana'));
select public.accept_ai_notice('weekly_summary');
select results_eq($$ select feature, accepted_at from public.ai_notices $$,
  $$ values ('weekly_summary', now() - interval '1 day') $$, 'DGN-31 accepting twice keeps the first time');
select public.accept_ai_notice('weekly_summary', 'openai');
select results_eq($$ select provider, accepted_at >= now() from public.ai_notices $$,
  $$ values ('openai', true) $$, 'DGN-57 accepting for another provider replaces the provider and the time');
select public.turn_off_weekly_summary();
select is(
  (select count(*)::int from public.ai_notices) + (select count(*)::int from public.diagnosis_summaries),
  0, 'DGN-36 turning the switch off deletes the notice and the paragraph');
select is((select username from public.leetcode_profiles), 'ana-new', 'DGN-36 the switch keeps the username');
select tests.clear_authentication();
reset role;
select is((select count(*)::int from public.ai_notices where user_id = tests.user_id('ben')), 1,
  'DGN-36 the switch of another user is unchanged');

-- =============================================================================================
-- DATA-24, DGN-41, DGN-42: AI calls
-- =============================================================================================
set local role service_role;
insert into public.ai_calls (user_id, task, model, input_tokens, output_tokens, latency_ms, status, created_at)
values
  (tests.user_id('ana'), 'weekly_summary', 'claude-haiku-5-5', 700, 80, 900, 'ok', '2026-12-01 00:00:00+00'),
  (tests.user_id('ben'), 'weekly_summary', 'claude-haiku-5-5', 2147483647, 1, 900, 'invalid_output', '2026-12-02 00:00:00+00'),
  (tests.user_id('ben'), 'weekly_summary', 'other', 5, 6, 900, 'ok', '2026-12-03 00:00:00+00'),
  (tests.user_id('ana'), 'weekly_summary', 'claude-haiku-5-5', 9, 9, 900, 'ok', '2026-11-30 23:59:59+00');
select results_eq(
  $$ select model, input_tokens, output_tokens from public.get_ai_usage_since('2026-12-01 00:00:00+00') order by 1 $$,
  $$ values ('claude-haiku-5-5', 2147484347::bigint, 81::bigint), ('other', 5::bigint, 6::bigint) $$,
  'DGN-41 token sums per model over all users, from the given time on');
select is_empty($$ select * from public.get_ai_usage_since('2027-01-01 00:00:00+00') $$,
  'DGN-41 a month without calls has no row');
select throws_ok($$ select * from public.get_ai_usage_since(null) $$, '22023', 'INVALID_ARGUMENT',
  'DGN-41 a null time is an error, not an empty sum');
select throws_ok(
  format('insert into public.ai_calls (user_id, task, model, input_tokens, output_tokens, latency_ms, status)
          values (%L, %L, %L, 1, 1, 1, %L)', tests.user_id('ana'), c.task, c.model, c.status),
  '23514', null, 'DATA-24 DGN-42 ai_calls refuses ' || c.what)
from (values ('free text as the task', 'Focus on graphs.', 'm', 'ok'),
             ('free text as the model', 'weekly_summary', 'Focus on graphs.', 'ok'),
             ('an unknown status', 'weekly_summary', 'm', 'done')) as c(what, task, model, status);
select throws_ok($$ delete from public.ai_calls $$, '42501', null,
  'DATA-24 service_role cannot delete calls (the month sum would drop)');
reset role;

-- =============================================================================================
-- DATA-25: last day per problem, all time
-- =============================================================================================
insert into public.study_sessions (id, user_id, device_id, domain, started_at, ended_at)
values
  ('f1600000-0000-4000-8000-000000000001', tests.user_id('ana'), gen_random_uuid(), 'leetcode.com',
   '2024-01-10 12:00:00+00', '2024-01-10 12:10:00+00'),
  ('f1600000-0000-4000-8000-000000000002', tests.user_id('ana'), gen_random_uuid(), 'leetcode.com',
   '2026-12-01 01:00:00+00', '2026-12-01 01:10:00+00'),
  ('f1600000-0000-4000-8000-000000000003', tests.user_id('ana'), gen_random_uuid(), 'neetcode.io',
   '2023-05-05 12:00:00+00', '2023-05-05 12:10:00+00'),
  ('f1600000-0000-4000-8000-000000000004', tests.user_id('ben'), gen_random_uuid(), 'leetcode.com',
   '2026-12-20 12:00:00+00', '2026-12-20 12:10:00+00');
insert into public.study_session_problems (session_id, user_id, domain, problem_slug)
select id, user_id, domain, case domain::text when 'neetcode.io' then 'two-integer-sum' else 'two-sum' end
from public.study_sessions where id::text like 'f1600000%';

select tests.authenticate_as(tests.user_id('ana'));
select results_eq(
  $$ select domain, problem_slug, last_day from public.get_problem_last_days('UTC') $$,
  $$ values ('leetcode.com', 'two-sum', date '2026-12-01'), ('neetcode.io', 'two-integer-sum', date '2023-05-05') $$,
  'DATA-25 DGN-23 the last day per site and problem, all time, newest first, own rows only');
select is(
  (select last_day from public.get_problem_last_days('America/Sao_Paulo') where problem_slug = 'two-sum'),
  date '2026-11-30', 'DATA-25 DASH-07 the day is the local day of the time zone');
select throws_ok(format('select * from public.get_problem_last_days(%L)', z), '22023', 'INVALID_TIME_ZONE',
  'DATA-25 DATA-10 a wrong time zone is refused: ' || coalesce(quote_literal(z), 'null'))
from unnest(array[null, '', 'Mars/Olympus', '+03:00', 'UTC; select 1', repeat('A', 65)]) as z;
select tests.clear_authentication();
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select * from public.get_problem_last_days('UTC') $$, 'PT401', 'NOT_AUTHENTICATED',
  'DATA-25 a request without a user is refused');
reset role;
select tests.clear_authentication();

-- =============================================================================================
-- SEC-07: nothing ana does changes a row of ben, and nothing of ben decides what ana may do
-- =============================================================================================
delete from private.leetcode_import_attempts;
delete from private.leetcode_import_cooldowns;
delete from claims;
update private.leetcode_import_state set paused_until = null, in_flight_since = null, claim_id = null;
delete from public.leetcode_profiles;
delete from public.leetcode_topic_counts;
delete from public.diagnosis_summaries;
delete from public.ai_notices;
insert into public.leetcode_profiles
  (user_id, username, solved_easy, solved_medium, solved_hard, solved_all, imported_at)
select tests.user_id(n), n, 7, 7, 7, 21, now() - interval '2 hours' from unnest(array['ana', 'ben']) as n;
insert into public.leetcode_topic_counts (user_id, topic_slug, solved)
select tests.user_id(n), t, 7 from unnest(array['ana', 'ben']) as n, unnest(array['array', 'graph']) as t;
insert into public.diagnosis_summaries (user_id, paragraph, model, created_at)
select tests.user_id(n), 'Focus on graphs.', 'm', now() from unnest(array['ana', 'ben']) as n;
insert into public.ai_notices (user_id, feature)
select tests.user_id(n), 'weekly_summary' from unnest(array['ana', 'ben']) as n;
-- ben: in cooldown, with five attempts in the window and one older than it.
insert into private.leetcode_import_cooldowns values (tests.user_id('ben'), now() - interval '2 hours');
insert into private.leetcode_import_attempts (user_id, created_at)
select tests.user_id('ben'), now() - h * interval '1 hour' from unnest(array[2, 3, 4, 5, 6, 30]) as h;

-- Every row of a user in the tables a function of this file writes.
create function pg_temp.rows_of(uid uuid)
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'profile', (select jsonb_agg(to_jsonb(t)) from public.leetcode_profiles t where t.user_id = uid),
    'topics', (select jsonb_agg(to_jsonb(t) order by t.topic_slug) from public.leetcode_topic_counts t where t.user_id = uid),
    'summary', (select jsonb_agg(to_jsonb(t)) from public.diagnosis_summaries t where t.user_id = uid),
    'notices', (select jsonb_agg(to_jsonb(t)) from public.ai_notices t where t.user_id = uid),
    'cooldown', (select jsonb_agg(to_jsonb(t)) from private.leetcode_import_cooldowns t where t.user_id = uid),
    'attempts', (select jsonb_agg(to_jsonb(t) order by t.created_at) from private.leetcode_import_attempts t where t.user_id = uid));
$$;
create temp table before_ana on commit drop as select pg_temp.rows_of(tests.user_id('ben')) as ben;
select is(
  (select count(*)::int from before_ana, jsonb_each(ben) as e where jsonb_typeof(e.value) = 'array'),
  6, 'SEC-07 the other user has rows in all six tables');

set local role service_role;
insert into claims select outcome, claim_id from public.begin_leetcode_import(tests.user_id('ana'));
select is((select name from claims), 'ok',
  'DGN-05 SEC-07 the cooldown and the attempts of another user do not block an import');
reset role;
select is(pg_temp.rows_of(tests.user_id('ben')), (select ben from before_ana),
  'DGN-05 SEC-07 begin changes no row of another user');
set local role service_role;
select is(
  public.finish_leetcode_import(tests.user_id('ana'), (select id from claims), 1, 1, 1, 3,
    '[{"topic_slug":"array","solved":1,"last_accepted_at":null}]'),
  true, 'DGN-10 the import of one user is stored');
reset role;
select is(pg_temp.rows_of(tests.user_id('ben')), (select ben from before_ana),
  'DGN-10 SEC-07 finish changes no row of another user');

select tests.authenticate_as(tests.user_id('ana'));
select public.save_leetcode_username('ana-2');
reset role;
select is(pg_temp.rows_of(tests.user_id('ben')), (select ben from before_ana),
  'DGN-03 SEC-07 a username change changes no row of another user');
set local role authenticated;
select public.remove_leetcode_username();
reset role;
select is(pg_temp.rows_of(tests.user_id('ben')), (select ben from before_ana),
  'DGN-03 SEC-07 Remove changes no row of another user');
set local role authenticated;
select public.accept_ai_notice('weekly_summary');
select public.turn_off_weekly_summary();
reset role;
select is(pg_temp.rows_of(tests.user_id('ben')), (select ben from before_ana),
  'DGN-31 DGN-36 SEC-07 the notice and the switch change no row of another user');
set local role authenticated;
select public.save_leetcode_username('ana-2');
select tests.clear_authentication();
reset role;

-- Anonymous reads, table by table: ben has rows in each of them.
select tests.authenticate_as(tests.user_id('ben'));
select results_eq(
  $$ select (select count(*)::int from public.leetcode_profiles), (select count(*)::int from public.leetcode_topic_counts),
            (select count(*)::int from public.diagnosis_summaries), (select count(*)::int from public.ai_notices) $$,
  $$ values (1, 2, 1, 1) $$, 'DATA-20 SEC-07 a signed-in user reads their rows in the four tables');
select set_config('request.jwt.claims',
  json_build_object('sub', tests.user_id('ben'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select is_empty('select 1 from public.' || t, 'DATA-20 SEC-07 an anonymous sign-in reads nothing of ' || t)
from unnest(array['leetcode_profiles', 'leetcode_topic_counts', 'diagnosis_summaries', 'ai_notices']) as t;
select tests.clear_authentication();
reset role;

-- =============================================================================================
-- DGN-06: a claim works only with the user it was given to
-- =============================================================================================
delete from private.leetcode_import_cooldowns;
delete from private.leetcode_import_attempts;
delete from claims;
set local role service_role;
insert into claims select 'ben', claim_id from public.begin_leetcode_import(tests.user_id('ben'));
reset role;
truncate before_ana;
insert into before_ana select jsonb_build_object('ana', pg_temp.rows_of(tests.user_id('ana')),
  'ben', pg_temp.rows_of(tests.user_id('ben')), 'state', (select to_jsonb(s) from private.leetcode_import_state s));
set local role service_role;
select is(public.finish_leetcode_import(u, (select id from claims), 9, 9, 9, 27, '[]'), false,
  'DGN-06 finish refuses the claim of another user, ' || what)
from (values (tests.user_id('ana'), 'called for a user'), (gen_random_uuid(), 'called for a deleted account')) as v(u, what);
select is(public.fail_leetcode_import(u, (select id from claims), false), false,
  'DGN-06 fail refuses the claim of another user, ' || what)
from (values (tests.user_id('ana'), 'called for a user'), (gen_random_uuid(), 'called for a deleted account')) as v(u, what);
reset role;
select is(
  jsonb_build_object('ana', pg_temp.rows_of(tests.user_id('ana')), 'ben', pg_temp.rows_of(tests.user_id('ben')),
    'state', (select to_jsonb(s) from private.leetcode_import_state s)),
  (select ben from before_ana), 'DGN-06 a claim used for the wrong user changes nothing: the slot stays taken');
set local role service_role;
select is(public.fail_leetcode_import(tests.user_id('ana'), (select id from claims), true), false,
  'DGN-08 a block reported for the wrong user does not free the slot');
reset role;
select results_eq(
  $$ select claim_id = (select id from claims), paused_until from private.leetcode_import_state $$,
  $$ values (true, now() + interval '24 hours') $$, 'DGN-08 but it still pauses the service');
update private.leetcode_import_state set paused_until = null;

-- A claim voided by a username change still frees its own slot, through fail too.
select tests.authenticate_as(tests.user_id('ben'));
select public.save_leetcode_username('ben-2');
select tests.clear_authentication();
reset role;
set local role service_role;
select is(public.fail_leetcode_import(tests.user_id('ben'), (select id from claims), false), true,
  'DGN-03 DGN-06 a failed import of the old username frees its slot');
select is((select outcome from public.begin_leetcode_import(tests.user_id('ana'))), 'ok',
  'DGN-06 the next import can start');
reset role;

-- =============================================================================================
-- DATA-12: the account is deleted while its import runs
-- =============================================================================================
update private.leetcode_import_state set paused_until = null, in_flight_since = null, claim_id = null;
set local role service_role;
insert into claims select 'ana5', claim_id from public.begin_leetcode_import(tests.user_id('ana'));
reset role;
delete from auth.users where id = tests.user_id('ana');
set local role service_role;
select is(
  public.finish_leetcode_import(tests.user_id('ana'), (select id from claims where name = 'ana5'), 1, 1, 1, 3, '[]'),
  false, 'DATA-12 the import of a deleted account stores nothing');
select is((select outcome from public.begin_leetcode_import(tests.user_id('ben'))), 'ok',
  'DATA-12 DGN-06 the import of a deleted account frees the slot');
reset role;
-- A session can outlive its account until the token expires.
select tests.authenticate_as(tests.user_id('ana'));
select throws_ok(q, 'PT401', 'NOT_AUTHENTICATED', 'DATA-12 a session of a deleted account is refused: ' || q)
from unnest(array[
  $$ select public.save_leetcode_username('ana') $$, $$ select public.remove_leetcode_username() $$,
  $$ select public.accept_ai_notice('weekly_summary') $$, $$ select public.turn_off_weekly_summary() $$
]) as q;
select tests.clear_authentication();
reset role;

select * from finish();
rollback;
