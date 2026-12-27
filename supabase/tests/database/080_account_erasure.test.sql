-- Account erasure (DATA-12, AUTH-13; grill T4; PRB-16: slugs and the setting go too): deleting an auth user, as the dashboard's
-- delete path does (auth admin deleteUser removes the auth.users row), leaves no row of that
-- user in any table with a user_id column. The tables are discovered from information_schema,
-- so a table added later is covered automatically: if it forgets `on delete cascade`, this fails.
begin;
select plan(6);

select tests.create_user('erased');
select tests.create_user('kept');

-- Known user-owned tables, seeded for both users. Tables discovered below that are not seeded
-- here are still checked (they must be empty for the erased user, which proves less, so add a
-- seed row for every new table).
insert into public.tracked_domains (user_id, domain)
values (tests.user_id('erased'), 'leetcode.com'), (tests.user_id('kept'), 'leetcode.com');
insert into public.study_sessions (id, user_id, device_id, domain, started_at, ended_at)
values
  ('e0000000-0000-4000-8000-000000000001', tests.user_id('erased'), gen_random_uuid(),
   'leetcode.com', '2026-11-05 09:00:00+00', '2026-11-05 09:10:00+00'),
  ('e0000000-0000-4000-8000-000000000002', tests.user_id('kept'), gen_random_uuid(),
   'leetcode.com', '2026-11-05 09:00:00+00', '2026-11-05 09:10:00+00');
insert into private.link_requests (user_id)
values (tests.user_id('erased')), (tests.user_id('kept'));
insert into public.account_settings (user_id, track_problems)
values (tests.user_id('erased'), true), (tests.user_id('kept'), true);
insert into public.admins (user_id)
values (tests.user_id('erased')), (tests.user_id('kept'));
insert into public.problem_rules (user_id, domain, prefix, kind, label, confirmed_at)
values
  (tests.user_id('erased'), 'hellointerview.com', array['practice'], 'id', 'x', now()),
  (tests.user_id('kept'), 'hellointerview.com', array['practice'], 'id', 'x', now());
insert into public.study_session_problems (session_id, user_id, domain, problem_slug)
values
  ('e0000000-0000-4000-8000-000000000001', tests.user_id('erased'), 'leetcode.com', 'two-sum'),
  ('e0000000-0000-4000-8000-000000000002', tests.user_id('kept'), 'leetcode.com', 'two-sum');

-- v2.0 diagnosis (DATA-20..24 and the private import bookkeeping, #320; the weekly summary claim, #324).
insert into public.leetcode_profiles (user_id, username)
values (tests.user_id('erased'), 'erased'), (tests.user_id('kept'), 'kept');
insert into public.leetcode_topic_counts (user_id, topic_slug, solved)
values (tests.user_id('erased'), 'array', 1), (tests.user_id('kept'), 'array', 1);
insert into public.diagnosis_summaries (user_id, last_failed_at)
values (tests.user_id('erased'), now()), (tests.user_id('kept'), now());
insert into public.ai_notices (user_id, feature)
values (tests.user_id('erased'), 'weekly_summary'), (tests.user_id('kept'), 'weekly_summary');
insert into public.ai_calls (user_id, task, model, input_tokens, output_tokens, latency_ms, status)
values (tests.user_id('erased'), 'weekly_summary', 'm', 1, 1, 1, 'ok'),
       (tests.user_id('kept'), 'weekly_summary', 'm', 1, 1, 1, 'ok');
insert into private.leetcode_import_attempts (user_id)
values (tests.user_id('erased')), (tests.user_id('kept'));
insert into private.leetcode_import_cooldowns (user_id, last_import_at)
values (tests.user_id('erased'), now()), (tests.user_id('kept'), now());
insert into private.weekly_summary_claims (user_id, claim_id, started_at, notice_accepted_at)
values (tests.user_id('erased'), gen_random_uuid(), now(), now()),
       (tests.user_id('kept'), gen_random_uuid(), now(), now());

-- Every base table in the application schemas with a user_id column OR a column that references
-- auth.users(id) by foreign key, whatever its name (pg_constraint).
create temp table user_tables on commit drop as
select distinct schema_name, table_name, column_name from (
  select c.table_schema::text as schema_name, c.table_name::text as table_name, c.column_name::text as column_name
  from information_schema.columns c
  join information_schema.tables t
    on t.table_schema = c.table_schema and t.table_name = c.table_name
  where c.column_name = 'user_id' and t.table_type = 'BASE TABLE'
  union
  select n.nspname::text, cl.relname::text, a.attname::text
  from pg_constraint k
  join pg_class cl on cl.oid = k.conrelid and cl.relkind = 'r'
  join pg_namespace n on n.oid = cl.relnamespace
  join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
  where k.contype = 'f' and k.confrelid = 'auth.users'::regclass and cardinality(k.conkey) = 1
) found
where schema_name in ('public', 'private');

-- "schema.table" names that hold at least one row of `uid`.
create function pg_temp.tables_holding(uid uuid)
returns text[]
language plpgsql
as $$
declare
  t record;
  held text[] := '{}';
  n bigint;
begin
  for t in select * from user_tables order by 1, 2 loop
    execute format('select count(*) from %I.%I where %I = $1', t.schema_name, t.table_name, t.column_name)
      into n using uid;
    if n > 0 then
      held := held || (t.schema_name || '.' || t.table_name);
    end if;
  end loop;
  return held;
end;
$$;

-- No trivial pass: every discovered table must be seeded above. A new table fails here until a
-- seed row for both users is added to this file.
select is(
  (select array_agg(schema_name || '.' || table_name order by schema_name, table_name) from user_tables
   where schema_name || '.' || table_name <> all (array['private.leetcode_import_attempts', 'private.leetcode_import_cooldowns',
     'private.link_requests', 'private.weekly_summary_claims', 'public.account_settings', 'public.admins', 'public.ai_calls',
     'public.ai_notices', 'public.diagnosis_summaries', 'public.leetcode_profiles',
     'public.leetcode_topic_counts', 'public.problem_rules', 'public.study_session_problems',
     'public.study_sessions', 'public.tracked_domains'])),
  null::text[],
  'TEST-04 DATA-12 every user-owned table found has a seed row in this test (add one for a new table)'
);

select ok(
  (select array_agg(schema_name || '.' || table_name order by schema_name, table_name) from user_tables)
    @> array['private.leetcode_import_attempts', 'private.leetcode_import_cooldowns',
     'private.link_requests', 'private.weekly_summary_claims', 'public.account_settings', 'public.admins', 'public.ai_calls',
     'public.ai_notices', 'public.diagnosis_summaries', 'public.leetcode_profiles',
     'public.leetcode_topic_counts', 'public.problem_rules', 'public.study_session_problems',
     'public.study_sessions', 'public.tracked_domains'],
  'TEST-04 DATA-12 discovery finds the known user-owned tables'
);
select ok(
  pg_temp.tables_holding(tests.user_id('erased'))
    = (select array_agg(schema_name || '.' || table_name order by schema_name, table_name) from user_tables),
  'TEST-04 DATA-12 the user owns rows in every discovered table before deletion'
);

-- The delete path: Supabase Auth's admin deleteUser removes the auth.users row.
delete from auth.users where id = tests.user_id('erased');

select is(
  pg_temp.tables_holding(tests.user_id('erased')),
  '{}'::text[],
  'TEST-04 DATA-12 after deleting the user no table with a user_id column holds a row of that user'
);
select is(
  (select count(*)::int from auth.users where id = tests.user_id('erased')),
  0, 'TEST-04 AUTH-13 the auth user is gone'
);
select ok(
  pg_temp.tables_holding(tests.user_id('kept'))
    @> array['private.leetcode_import_attempts', 'private.leetcode_import_cooldowns',
     'private.link_requests', 'private.weekly_summary_claims', 'public.account_settings', 'public.admins', 'public.ai_calls',
     'public.ai_notices', 'public.diagnosis_summaries', 'public.leetcode_profiles',
     'public.leetcode_topic_counts', 'public.problem_rules', 'public.study_session_problems',
     'public.study_sessions', 'public.tracked_domains'],
  'TEST-04 DATA-12 deleting one user leaves another user''s rows untouched'
);

select * from finish();
rollback;
