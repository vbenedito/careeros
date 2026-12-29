-- Write path of the weekly paragraph (#324): begin, check, finish, fail and release (DGN-29, DGN-30,
-- DATA-22). now() does not move inside a test, and the functions read clock_timestamp(): time passes
-- by moving the stored times back, and stored times are compared with a margin.
-- Two parallel sessions are tested through the API: apps/web/tests/integration/weekly-summary.int.test.ts.
begin;
create extension if not exists pgtap with schema extensions;
select plan(113);

select tests.create_user('ana');
select tests.create_user('ben');

create temp table claim (id uuid) on commit drop;

-- `begin` for a user as service_role: the outcome. The claim id goes to `claim`.
create function pg_temp.begin_for(name text)
returns text
language plpgsql
as $$
declare
  r record;
  v_user uuid := tests.user_id(name);
begin
  set local role service_role;
  select * into strict r from public.begin_weekly_summary(v_user);
  reset role;
  if r.claim_id is not null then
    delete from claim;
    insert into claim values (r.claim_id);
  end if;
  return r.outcome;
end;
$$;
-- The same without a result: a bare `ok` line would read as a TAP test.
create function pg_temp.take_claim(name text)
returns void
language plpgsql
as $$ begin perform pg_temp.begin_for(name); end; $$;
-- Minutes until next_at, rounded.
create function pg_temp.wait_min(name text)
returns integer
language sql
as $$ select round(extract(epoch from next_at - now()) / 60)::int
      from public.begin_weekly_summary(tests.user_id(name)) $$;
create function pg_temp.finish_for(name text, paragraph text default 'Focus on graphs.')
returns boolean
language sql
as $$ select public.finish_weekly_summary(tests.user_id(name), (select id from claim), paragraph, 'model-1') $$;
create function pg_temp.check_for(name text)
returns boolean
language sql
as $$ select public.check_weekly_summary(tests.user_id(name), (select id from claim)) $$;
create function pg_temp.fail_for(name text)
returns boolean
language sql
as $$ select public.fail_weekly_summary(tests.user_id(name), (select id from claim)) $$;
create function pg_temp.call_of(name text, call_status text, ago interval)
returns void
language sql
as $$ insert into public.ai_calls (user_id, task, model, input_tokens, output_tokens, latency_ms, status, created_at)
      values (tests.user_id(name), 'weekly_summary', 'model-1', 1, 1, 1, call_status, now() - ago) $$;
-- Ana and Ben start again: notice accepted two days ago, one imported username each, nothing else.
create function pg_temp.start_again()
returns void
language plpgsql
as $$
begin
  delete from private.weekly_summary_claims where true;
  delete from private.leetcode_import_cooldowns where true;
  delete from public.diagnosis_summaries where true;
  delete from public.ai_calls where true;
  delete from public.ai_notices where true;
  delete from public.leetcode_profiles where true;
  insert into public.ai_notices (user_id, feature, accepted_at)
  select tests.user_id(n), 'weekly_summary', now() - interval '2 days' from unnest(array['ana', 'ben']) as n;
  insert into public.leetcode_profiles (user_id, username, solved_easy, solved_medium, solved_hard,
    solved_all, imported_at, created_at)
  select tests.user_id(n), n, 1, 1, 1, 3, now() - interval '1 day', now() - interval '3 days'
  from unnest(array['ana', 'ben']) as n;
  insert into private.leetcode_import_cooldowns (user_id, last_import_at)
  select tests.user_id(n), now() - interval '1 day' from unnest(array['ana', 'ben']) as n;
end;
$$;
-- Runs one of the user's own functions, as the signed-in user.
create function pg_temp.as_user(name text, query text)
returns void
language plpgsql
as $$
begin
  perform tests.authenticate_as(tests.user_id(name));
  execute query;
  perform tests.clear_authentication();
  reset role;
end;
$$;
create function pg_temp.summary_of(name text)
returns text
language sql
as $$ select concat_ws('|', coalesce(paragraph, '-'), coalesce(model, '-'), last_failed_at is not null)
      from public.diagnosis_summaries where user_id = tests.user_id(name) $$;

-- =============================================================================================
-- Shape and grants (SEC-07)
-- =============================================================================================
select columns_are('private', 'weekly_summary_claims',
  array['user_id', 'claim_id', 'started_at', 'notice_accepted_at', 'profile_created_at',
        'profile_imported_at', 'last_import_at', 'failed_at', 'finished_at'],
  'DATA-22 DGN-43 the claim holds ids and times only: no username, number or text');
select col_is_pk('private', 'weekly_summary_claims', 'user_id', 'DATA-22 DGN-30 one claim per user');
select table_privs_are('private', 'weekly_summary_claims', r, array[]::text[],
  'DATA-22 SEC-07 no direct access for ' || r)
from unnest(array['anon', 'authenticated', 'service_role']) as r;
select is(
  array(
    select p.proname || ':' || r.name from pg_proc p
    cross join (values ('anon'), ('authenticated'), ('public'), ('service_role')) as r(name)
    where p.proname like '%weekly_summary%' and p.proname <> 'turn_off_weekly_summary'
      and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and has_function_privilege(r.name, p.oid, 'execute')
    order by 1),
  array['begin_weekly_summary:service_role', 'check_weekly_summary:service_role', 'fail_weekly_summary:service_role',
        'finish_weekly_summary:service_role', 'release_weekly_summary:service_role'],
  'DATA-22 SEC-07 only service_role can call the five functions, and nobody the helpers');
select ok(
  (select bool_and(prosecdef) and count(*) = 5 from pg_proc
   where pronamespace = 'public'::regnamespace
     and proname in ('begin_weekly_summary', 'check_weekly_summary', 'finish_weekly_summary', 'fail_weekly_summary', 'release_weekly_summary')),
  'DATA-22 the five functions are SECURITY DEFINER');
select tests.authenticate_as(tests.user_id('ana'));
select throws_ok(q, '42501', null, 'DGN-30 SEC-07 a signed-in user is refused: ' || q)
from unnest(array[
  $$ select * from public.begin_weekly_summary(tests.user_id('ana')) $$,
  $$ select public.check_weekly_summary(tests.user_id('ana'), gen_random_uuid()) $$,
  $$ select public.finish_weekly_summary(tests.user_id('ana'), gen_random_uuid(), 'x', 'm') $$,
  $$ select public.fail_weekly_summary(tests.user_id('ana'), gen_random_uuid()) $$,
  $$ select public.release_weekly_summary(tests.user_id('ana'), gen_random_uuid()) $$]) as q;
select tests.clear_authentication();
reset role;

-- =============================================================================================
-- Input checks: an error never repeats a value (DGN-43)
-- =============================================================================================
select throws_ok($$ select * from public.begin_weekly_summary(null) $$, '22023', 'INVALID_ARGUMENT',
  'DGN-30 begin needs a user');
select throws_ok($$ select * from public.begin_weekly_summary(tests.user_id('ana'), null) $$, '22023',
  'INVALID_ARGUMENT', 'DGN-57 begin needs a provider');
select throws_ok($$ select public.check_weekly_summary(tests.user_id('ana'), null) $$,
  '22023', 'INVALID_ARGUMENT', 'DGN-31 check needs a claim');
select throws_ok($$ select public.finish_weekly_summary(tests.user_id('ana'), null, 'x', 'm') $$,
  '22023', 'INVALID_ARGUMENT', 'DGN-30 finish needs a claim');
select throws_ok($$ select public.fail_weekly_summary(null, gen_random_uuid()) $$,
  '22023', 'INVALID_ARGUMENT', 'DGN-30 fail needs a user');
select throws_ok($$ select public.release_weekly_summary(tests.user_id('ana'), null) $$,
  '22023', 'INVALID_ARGUMENT', 'DGN-30 release needs a claim');
select throws_ok(
  format('select public.finish_weekly_summary(tests.user_id(''ana''), gen_random_uuid(), %L, ''m'')', p),
  '22023', 'INVALID_PARAGRAPH', 'DGN-33 AC11 finish refuses ' || what)
from (values (null, 'no paragraph'), ('', 'an empty paragraph'), (repeat('é', 601), '601 characters')) as v(p, what);
select throws_ok(
  format('select public.finish_weekly_summary(tests.user_id(''ana''), gen_random_uuid(), ''x'', %L)', m),
  '22023', 'INVALID_MODEL', 'DATA-22 finish refuses a model id that is not one: ' || coalesce(m, 'null'))
from unnest(array[null, 'Focus on graphs.', repeat('m', 101)]) as m;

-- =============================================================================================
-- DGN-30, DGN-31: begin and finish
-- =============================================================================================
select pg_temp.start_again();
select is((select outcome from public.begin_weekly_summary(gen_random_uuid())), 'no_account',
  'DATA-12 no claim for an account that does not exist');
-- DGN-57: the notice of `start_again` was accepted for Anthropic.
select is((select outcome from public.begin_weekly_summary(tests.user_id('ana'), 'openai')), 'notice',
  'DGN-57 DGN-31 a notice accepted for another provider does not count');
select is((select count(*)::int from private.weekly_summary_claims), 0, 'DGN-57 that refusal writes nothing');
select pg_temp.take_claim('ana');
select is(pg_temp.check_for('ana'), true, 'DGN-57 accepted for this provider, the numbers may leave');
select pg_temp.as_user('ana', $$ select public.accept_ai_notice('weekly_summary', 'openai') $$);
select is(pg_temp.check_for('ana'), false,
  'DGN-57 accepting for another provider stops the try that is running for the first');
select is(pg_temp.begin_for('ana'), 'notice', 'DGN-57 the first provider needs a new acceptance');
select pg_temp.start_again();
delete from public.ai_notices where user_id = tests.user_id('ana');
select is(pg_temp.begin_for('ana'), 'notice', 'DGN-31 AC9 no claim before the notice is accepted');
select is((select count(*)::int from private.weekly_summary_claims), 0, 'DGN-31 a refusal writes nothing');
select pg_temp.start_again();
select is(pg_temp.begin_for('ana'), 'ok', 'DGN-30 begin gives a claim');
select is(pg_temp.begin_for('ana'), 'busy', 'DGN-30 AC9 a second view is told busy while the first one runs');
select is(pg_temp.wait_min('ana'), 2, 'DGN-30 busy ends with the lease of 120 seconds');
select is(pg_temp.begin_for('ben'), 'ok', 'DGN-30 the claim of one user does not block another');
select is(pg_temp.check_for('ben'), true, 'DGN-31 check answers true for a running claim with unchanged data');
select is(pg_temp.check_for('ana'), false, 'DGN-31 SEC-07 check refuses the claim of another user');
select is(pg_temp.begin_for('ben'), 'busy', 'DGN-31 check does not end the claim');
select is(pg_temp.finish_for('ana'), false, 'DGN-30 SEC-07 the claim of another user is refused');
select is(public.release_weekly_summary(tests.user_id('ana'), (select id from claim)), false,
  'DGN-30 SEC-07 release refuses the claim of another user');
select is(pg_temp.fail_for('ana'), false, 'DGN-30 SEC-07 fail refuses the claim of another user');
select is(pg_temp.finish_for('ben', repeat('é', 600)), true, 'DGN-33 finish stores a paragraph of 600 characters');
select is(pg_temp.summary_of('ana'), null, 'DATA-22 SEC-07 finish writes no row of another user');

select pg_temp.start_again();
insert into public.diagnosis_summaries (user_id, paragraph, model, created_at, last_failed_at)
values (tests.user_id('ana'), 'Old.', 'model-0', now() - interval '7 days', now() - interval '60 minutes');
select is(pg_temp.begin_for('ana'), 'ok', 'DGN-29 DGN-30 a paragraph of exactly 7 days and a failure of 60 minutes ago allow a try');
select is(pg_temp.finish_for('ana'), true, 'DGN-30 finish stores the paragraph');
select is(pg_temp.summary_of('ana'), 'Focus on graphs.|model-1|f',
  'DATA-22 finish replaces the paragraph and clears the last failure');
select ok((select created_at between now() and clock_timestamp() from public.diagnosis_summaries),
  'DGN-29 created_at is the time the paragraph was stored');
select is(pg_temp.check_for('ana'), false, 'DGN-31 check refuses a finished claim');
select is(pg_temp.finish_for('ana', 'Other.'), true, 'DGN-30 finish repeated after a lost reply answers true');
select is(pg_temp.summary_of('ana'), 'Focus on graphs.|model-1|f', 'DGN-30 a repeated finish changes nothing');
select is(pg_temp.fail_for('ana'), false, 'DGN-30 fail after a stored finish changes nothing');
select is(pg_temp.summary_of('ana'), 'Focus on graphs.|model-1|f', 'DGN-30 the paragraph stays without a failure');
select is(pg_temp.begin_for('ana'), 'not_due', 'DGN-30 AC9 a second view within 7 days gets no claim');
select is(pg_temp.wait_min('ana'), 7 * 24 * 60, 'DGN-30 the next paragraph is due 7 days later');
update public.diagnosis_summaries set created_at = now() - interval '7 days' + interval '1 minute';
update private.weekly_summary_claims set finished_at = now() - interval '8 days';
select is(pg_temp.wait_min('ana'), 1, 'DGN-29 DGN-30 one minute before 7 days it is still not due');

-- =============================================================================================
-- DGN-30: a failed try waits 60 minutes and keeps the last good paragraph
-- =============================================================================================
select pg_temp.start_again();
select pg_temp.take_claim('ana');
select is(pg_temp.fail_for('ana'), true, 'DGN-35 fail ends the claim');
select is(pg_temp.summary_of('ana'), '-|-|t', 'DATA-22 DGN-30 a failed first try is a row without a paragraph');
select is(pg_temp.check_for('ana'), false, 'DGN-31 check refuses a failed claim');
select is(pg_temp.fail_for('ana'), false, 'DGN-30 a repeated fail does not move the wait');
select is(pg_temp.finish_for('ana'), false, 'DGN-30 a failed claim stores nothing');
select is(pg_temp.begin_for('ana'), 'retry_wait', 'DGN-30 no new try right after a failure');
select is(pg_temp.wait_min('ana'), 60, 'DGN-30 the next try is allowed 60 minutes after the failure');
select pg_temp.start_again();
insert into public.diagnosis_summaries (user_id, paragraph, model, created_at)
values (tests.user_id('ana'), 'Old.', 'model-0', now() - interval '8 days');
select pg_temp.take_claim('ana');
select pg_temp.fail_for('ana');
select is(pg_temp.summary_of('ana'), 'Old.|model-0|t', 'DGN-35 a failure keeps the last paragraph');

-- Provider calls count too, whatever the claim says.
select pg_temp.start_again();
select pg_temp.call_of('ana', 'refused_by_cap', interval '59 minutes');
select is(pg_temp.begin_for('ana'), 'retry_wait', 'DGN-30 DGN-41 a call refused by the cap waits 60 minutes');
select is(pg_temp.begin_for('ben'), 'ok', 'DGN-30 the calls of one user do not block another');
update public.ai_calls set created_at = now() - interval '60 minutes' where true;
select is(pg_temp.begin_for('ana'), 'ok', 'DGN-30 DGN-41 after 60 minutes a new try is allowed');
select pg_temp.start_again();
insert into public.ai_calls (user_id, task, model, input_tokens, output_tokens, latency_ms, status)
values (tests.user_id('ana'), 'code_review', 'model-1', 1, 1, 1, 'ok');
select is(pg_temp.begin_for('ana'), 'ok', 'DGN-30 the calls of another task do not count');

-- Nothing to summarize.
select is(public.release_weekly_summary(tests.user_id('ana'), (select id from claim)), true,
  'DGN-30 release ends the claim');
select is(pg_temp.summary_of('ana'), null, 'DGN-30 release is not a failure');
select is(pg_temp.begin_for('ana'), 'ok', 'DGN-30 after a release the next view may try');
select pg_temp.finish_for('ana');
select is(public.release_weekly_summary(tests.user_id('ana'), (select id from claim)), false,
  'DGN-30 release cannot undo a finished claim');

-- =============================================================================================
-- DGN-30: a claim that never ended
-- =============================================================================================
select pg_temp.start_again();
select pg_temp.take_claim('ana');
update private.weekly_summary_claims set started_at = now() - interval '119 seconds';
select is(pg_temp.begin_for('ana'), 'busy', 'DGN-30 the lease holds for 120 seconds');
update private.weekly_summary_claims set started_at = now() - interval '120 seconds';
select is(pg_temp.begin_for('ana'), 'retry_wait', 'DGN-30 after the lease it counts as a failed try');
select is(pg_temp.wait_min('ana'), 58, 'DGN-30 its wait runs from the start of the claim');
select pg_temp.as_user('ana', 'select public.turn_off_weekly_summary()');
select pg_temp.as_user('ana', $$ select public.accept_ai_notice('weekly_summary') $$);
select is(pg_temp.begin_for('ana'), 'retry_wait', 'DGN-30 DGN-36 the switch does not restart that wait');
select pg_temp.start_again();
select pg_temp.take_claim('ana');
update private.weekly_summary_claims set started_at = now() - interval '60 minutes';
create temp table old_claim on commit drop as select id from claim;
select is(pg_temp.begin_for('ana'), 'ok', 'DGN-30 60 minutes after its start a new try replaces it');
select is(public.check_weekly_summary(tests.user_id('ana'), (select id from old_claim)), false,
  'DGN-31 check refuses the replaced claim');
select is(public.finish_weekly_summary(tests.user_id('ana'), (select id from old_claim), 'Late.', 'm'), false,
  'DGN-30 a late finish of the replaced claim is refused');
select is(public.fail_weekly_summary(tests.user_id('ana'), (select id from old_claim)), false,
  'DGN-30 a late fail of the replaced claim is refused');
select is(pg_temp.summary_of('ana'), null, 'DGN-30 the replaced claim wrote nothing');
select is(pg_temp.finish_for('ana'), true, 'DGN-30 the new claim is not touched by the old one');

-- =============================================================================================
-- Product-owner decision 2026-12-27: the switch, Remove and a username change delete the paragraph
-- and do not restart the 7 days
-- =============================================================================================
create temp table resets (what text, name text, query text) on commit drop;
insert into resets values
  ('the switch off and on', 'switch', 'select public.turn_off_weekly_summary(), public.accept_ai_notice(''weekly_summary'')'),
  ('Remove', 'remove', 'select public.remove_leetcode_username()'),
  ('a username change', 'change', 'select public.save_leetcode_username(''other'')');
create function pg_temp.after_reset(query text, with_call boolean)
returns text
language plpgsql
as $$
declare
  v text;
begin
  perform pg_temp.start_again();
  perform pg_temp.begin_for('ana');
  perform pg_temp.finish_for('ana');
  update private.weekly_summary_claims set finished_at = now() - interval '6 days' where user_id = tests.user_id('ana');
  if with_call then
    -- Only the call is left to say that a paragraph was written.
    delete from private.weekly_summary_claims where user_id = tests.user_id('ana');
    perform pg_temp.call_of('ana', 'ok', interval '6 days');
  end if;
  perform pg_temp.as_user('ana', query);
  v := coalesce(pg_temp.summary_of('ana'), 'deleted');
  return v || ', ' || pg_temp.begin_for('ana') || ' for ' || pg_temp.wait_min('ana') / 60 || ' h';
end;
$$;
select is(pg_temp.after_reset(query, true), 'deleted, not_due for 24 h',
  'DGN-30 DATA-22 ' || what || ' does not restart the 7 days: the ok call counts') from resets;
select is(pg_temp.after_reset(query, false), 'deleted, not_due for 24 h',
  'DGN-30 DATA-22 ' || what || ' does not restart the 7 days, even when the call was not recorded') from resets;
select pg_temp.start_again();
select pg_temp.call_of('ana', 'ok', interval '7 days');
select is(pg_temp.begin_for('ana'), 'ok', 'DGN-30 an ok call of 7 days ago no longer counts');

-- =============================================================================================
-- The user's data changes during a try: check answers false, and finish stores nothing
-- =============================================================================================
create function pg_temp.changed_during(query text, own boolean)
returns text
language plpgsql
as $$
declare
  v_check boolean;
  v_finish boolean;
  v_repeat boolean;
begin
  perform pg_temp.start_again();
  perform pg_temp.begin_for('ana');
  if own then
    perform pg_temp.as_user('ana', query);
  else
    execute query;
  end if;
  v_check := pg_temp.check_for('ana');
  v_finish := pg_temp.finish_for('ana');
  v_repeat := pg_temp.finish_for('ana');
  return concat_ws(' ', v_check, v_finish, v_repeat, coalesce(pg_temp.summary_of('ana'), 'no row'));
end;
$$;
insert into resets values ('the switch off', 'off', 'select public.turn_off_weekly_summary()');
select is(pg_temp.changed_during(query, true), 'f f f no row',
  'DGN-03 DGN-31 DGN-36 AC16 ' || what || ' during a try: check says no and finish stores nothing') from resets;
select is(pg_temp.changed_during($$ update public.leetcode_profiles set imported_at = now() $$, false), 'f f f no row',
  'DGN-30 DGN-31 a new import during a try: check says no and finish stores nothing');
select is(pg_temp.begin_for('ana'), 'not_due', 'DGN-30 the refused paragraph was paid: the 7 days run');
-- No username at begin; one is saved, imported and removed during the call.
select pg_temp.start_again();
delete from public.leetcode_profiles where true;
select pg_temp.take_claim('ana');
update private.leetcode_import_cooldowns set last_import_at = now() where user_id = tests.user_id('ana');
select is(pg_temp.check_for('ana'), false, 'DGN-31 a username imported and removed during a try: check says no');
select is(pg_temp.finish_for('ana'), false,
  'DGN-03 a username imported and removed during the call: finish stores nothing');
select pg_temp.start_again();
delete from public.leetcode_profiles where true;
delete from private.leetcode_import_cooldowns where true;
select pg_temp.take_claim('ana');
select is(pg_temp.finish_for('ana'), true, 'DGN-13 with no username, and none saved meanwhile, the paragraph is stored');

-- A username never imported, removed and saved again: only created_at differs (three days ago at
-- begin, now() after the save).
select pg_temp.start_again();
update public.leetcode_profiles set solved_easy = null, solved_medium = null, solved_hard = null,
  solved_all = null, imported_at = null where true;
delete from private.leetcode_import_cooldowns where true;
select pg_temp.take_claim('ana');
select pg_temp.as_user('ana', 'select public.remove_leetcode_username()');
select pg_temp.as_user('ana', $$ select public.save_leetcode_username('ana') $$);
select ok((select p.created_at > c.profile_created_at and p.imported_at is null
           from public.leetcode_profiles p join private.weekly_summary_claims c using (user_id)
           where user_id = tests.user_id('ana')), 'DGN-03 the saved row differs from the old one by created_at only');
select is(pg_temp.check_for('ana'), false, 'DGN-03 DGN-31 a username removed and saved again: check says no');
select is(pg_temp.finish_for('ana'), false, 'DGN-03 a username removed and saved again: finish stores nothing');

-- What the server does when check says no: release, so nothing waits.
select pg_temp.start_again();
select pg_temp.take_claim('ana');
select pg_temp.as_user('ana', 'select public.turn_off_weekly_summary()');
select is(public.release_weekly_summary(tests.user_id('ana'), (select id from claim)), true,
  'DGN-36 release ends a claim after the switch is off');
select is(pg_temp.begin_for('ana'), 'notice', 'DGN-31 the next view sees the notice');
select pg_temp.as_user('ana', $$ select public.accept_ai_notice('weekly_summary') $$);
select is(pg_temp.begin_for('ana'), 'ok', 'DGN-30 DGN-31 no call was made: neither the 7 days nor the 60 minutes run');

-- A lost reply, then the user withdraws: the repeated finish must not hand the paragraph out.
select pg_temp.as_user('ana', 'select public.turn_off_weekly_summary()');
select is(pg_temp.finish_for('ana'), false, 'DGN-36 a finish repeated after the switch is off answers false');
select is(pg_temp.summary_of('ana'), null, 'DGN-36 and brings no paragraph back');

-- fail after a withdrawal brings no row back, and the wait still holds.
select pg_temp.start_again();
select pg_temp.take_claim('ana');
select pg_temp.as_user('ana', 'select public.turn_off_weekly_summary()');
select is(pg_temp.fail_for('ana'), true, 'DGN-36 fail ends the claim after the switch is off');
select is(pg_temp.summary_of('ana'), null, 'DGN-36 fail creates no row for a user who withdrew');
select pg_temp.as_user('ana', $$ select public.accept_ai_notice('weekly_summary') $$);
select is(pg_temp.begin_for('ana'), 'retry_wait', 'DGN-30 DGN-36 the failed try still counts after the switch is on again');

-- =============================================================================================
-- DATA-12: the account is deleted during the call
-- =============================================================================================
select pg_temp.start_again();
select pg_temp.take_claim('ana');
delete from auth.users where id = tests.user_id('ana');
select is(pg_temp.check_for('ana'), false, 'DATA-12 DGN-31 check for a deleted account says no');
select is(pg_temp.finish_for('ana'), false, 'DATA-12 finish for a deleted account stores nothing');
select is(pg_temp.fail_for('ana'), false, 'DATA-12 fail for a deleted account stores nothing');
select is((select count(*)::int from private.weekly_summary_claims where user_id = tests.user_id('ana')), 0,
  'DATA-12 AC15 the claim goes with the account');

select * from finish();
rollback;
