-- Problem catalog (#319): DGN-15..19, DATA-19, run as real roles.
-- Every signed-in user reads all rows; nobody but a migration writes them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

select tests.create_user('kate');
select tests.create_user('liam');

-- =============================================================================================
-- DATA-19: shape. The column lists are exact: a problem text or a user column would fail here.
-- =============================================================================================
select columns_are('public', 'problem_topics', array['slug', 'name'],
  'DATA-19 DGN-15 problem_topics holds a slug and a display name only');
select columns_are('public', 'problem_catalog',
  array['frontend_id', 'slug', 'difficulty', 'topic_slugs', 'paid', 'neetcode_150', 'neetcode_250',
        'neetcode_slug'],
  'DATA-19 DGN-15 DGN-19 problem_catalog holds no problem text and no user column');
select col_is_pk('public', 'problem_topics', 'slug', 'DATA-19 problem_topics.slug is the primary key');
select col_is_pk('public', 'problem_catalog', 'slug', 'DATA-19 problem_catalog.slug is the primary key');
select col_is_unique('public', 'problem_catalog', 'neetcode_slug', 'DATA-19 neetcode_slug is unique');
select ok(
  (select bool_and(relrowsecurity and relforcerowsecurity) from pg_class
   where oid in ('public.problem_topics'::regclass, 'public.problem_catalog'::regclass)),
  'DGN-19 both tables have RLS enabled and forced'
);

-- =============================================================================================
-- DGN-17: the shipped rows (none until the data migration) are consistent with each other.
-- =============================================================================================
select is(
  (select count(*)::int from public.problem_catalog c cross join unnest(c.topic_slugs) as t(slug)
   where not exists (select 1 from public.problem_topics p where p.slug = t.slug)),
  0, 'DGN-15 every topic of a shipped problem is in problem_topics'
);
select is(
  (select count(*)::int from public.problem_catalog where neetcode_150 and not neetcode_250),
  0, 'DGN-16 every shipped NeetCode 150 problem is also in the NeetCode 250'
);
select is(
  (select count(*)::int from public.problem_catalog a
   join public.problem_catalog b on b.slug = a.neetcode_slug),
  0, 'DGN-16 no shipped NeetCode slug is also the LeetCode slug of another problem'
);

-- From here on the test uses its own rows only (rolled back at the end).
delete from public.problem_catalog;
delete from public.problem_topics;
insert into public.problem_topics (slug, name) values ('array', 'Array'), ('hash-table', 'Hash Table');
insert into public.problem_catalog
  (frontend_id, slug, difficulty, topic_slugs, paid, neetcode_150, neetcode_250, neetcode_slug)
values
  (1, 'two-sum', 'Easy', array['array', 'hash-table'], false, true, true, 'two-integer-sum'),
  (2, 'no-topic', 'Hard', '{}', true, false, false, null),
  (3, 'also-no-link', 'Medium', array['array'], false, false, true, null);
select is((select count(*)::int from public.problem_catalog where neetcode_slug is null), 2,
  'DATA-19 several problems may have no NeetCode slug');

-- =============================================================================================
-- DATA-19: checks
-- =============================================================================================
select throws_ok(
  $$ insert into public.problem_topics values ('Hash Table', 'Hash Table') $$,
  '23514', null, 'DATA-19 a topic slug must match the slug pattern');
select throws_ok(
  $$ insert into public.problem_topics values ('graph', '') $$,
  '23514', null, 'DATA-19 a topic needs a name');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid) values (9, 'Two_Sum', 'Easy', false) $$,
  '23514', null, 'DATA-19 a slug must match the slug pattern');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid) values (9, repeat('a', 101), 'Easy', false) $$,
  '23514', null, 'DATA-19 a slug has at most 100 characters');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid) values (0, 'zero', 'Easy', false) $$,
  '23514', null, 'DATA-19 the frontend id is positive');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid) values (9, 'nine', 'easy', false) $$,
  '23514', null, 'DATA-19 the difficulty is Easy, Medium or Hard');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid, topic_slugs) values (9, 'nine', 'Easy', false, array['array', null]) $$,
  '23514', null, 'DATA-19 a null topic is refused');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid, topic_slugs) values (9, 'nine', 'Easy', false, array['']) $$,
  '23514', null, 'DATA-19 an empty topic is refused');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid, topic_slugs) values (9, 'nine', 'Easy', false, array['array,hash-table']) $$,
  '23514', null, 'DATA-19 two topics in one element are refused');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid, topic_slugs) values (9, 'nine', 'Easy', false, array['array,hash-table', null]) $$,
  '23514', null, 'DATA-19 a comma in one element does not make up for a null element');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid, topic_slugs) values (9, 'nine', 'Easy', false, array['Hash Table']) $$,
  '23514', null, 'DATA-19 a topic must match the slug pattern');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid, neetcode_slug) values (9, 'nine', 'Easy', false, 'nine') $$,
  '23514', null, 'DGN-16 the NeetCode slug is stored only when it differs');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid, neetcode_slug) values (9, 'nine', 'Easy', false, 'two-integer-sum') $$,
  '23505', null, 'DGN-16 a NeetCode slug links to one LeetCode problem');

-- =============================================================================================
-- DGN-19: grants and policies
-- =============================================================================================
select table_privs_are('public', 'problem_topics', 'authenticated', array['SELECT'],
  'DGN-19 authenticated: SELECT only on problem_topics');
select table_privs_are('public', 'problem_catalog', 'authenticated', array['SELECT'],
  'DGN-19 authenticated: SELECT only on problem_catalog');
select table_privs_are('public', 'problem_topics', 'anon', array[]::text[],
  'DGN-19 anon: nothing on problem_topics');
select table_privs_are('public', 'problem_catalog', 'anon', array[]::text[],
  'DGN-19 anon: nothing on problem_catalog');
select is(
  (select array_agg(t.name || ':' || p.name order by t.name, p.name)
   from (values ('problem_topics'), ('problem_catalog')) as t(name)
   cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) as p(name)
   where has_table_privilege('service_role', 'public.' || t.name, p.name)),
  null::text[], 'DATA-19 service_role cannot write the catalog: rows change only through migrations');
select policies_are('public', 'problem_topics',
  array['problem_topics_select_all', 'problem_topics_no_anonymous'],
  'DGN-19 problem_topics has the read policy and the anonymous guard only');
select policies_are('public', 'problem_catalog',
  array['problem_catalog_select_all', 'problem_catalog_no_anonymous'],
  'DGN-19 problem_catalog has the read policy and the anonymous guard only');

-- =============================================================================================
-- DGN-19: behaviour as a signed-in user, as anon and as an anonymous sign-in
-- =============================================================================================
select tests.authenticate_as(tests.user_id('kate'));
select is((select count(*)::int from public.problem_catalog), 3, 'DGN-19 a signed-in user reads every problem');
select is((select count(*)::int from public.problem_topics), 2, 'DGN-19 a signed-in user reads every topic');
select throws_ok(
  $$ insert into public.problem_catalog (frontend_id, slug, difficulty, paid) values (9, 'nine', 'Easy', false) $$,
  '42501', null, 'DGN-19 a signed-in user cannot insert a problem');
select throws_ok($$ update public.problem_catalog set paid = true $$,
  '42501', null, 'DGN-19 a signed-in user cannot update a problem');
select throws_ok($$ delete from public.problem_topics $$,
  '42501', null, 'DGN-19 a signed-in user cannot delete a topic');
select tests.clear_authentication();
reset role;

select tests.authenticate_as_anon();
select throws_ok($$ select * from public.problem_catalog $$,
  '42501', null, 'DGN-19 a request without a session cannot read the catalog');
select tests.clear_authentication();
reset role;

select tests.authenticate_as(tests.user_id('liam'));
select set_config('request.jwt.claims',
  json_build_object('sub', tests.user_id('liam'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select is(
  (select count(*)::int from public.problem_catalog) + (select count(*)::int from public.problem_topics),
  0, 'DGN-19 an anonymous sign-in sees no catalog row');
select tests.clear_authentication();
reset role;

-- DATA-12, acceptance 15: deleting an account leaves the catalog as it is.
delete from auth.users where id = tests.user_id('kate');
select is((select count(*)::int from public.problem_catalog), 3,
  'DATA-12 DGN-19 deleting an account does not change the catalog');

select * from finish();
rollback;
