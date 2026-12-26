-- get_catalog_topics (#387, #322): DATA-19, DGN-10, DGN-18, DGN-19.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

select tests.create_user('ida');
delete from public.problem_catalog;
insert into public.problem_catalog (frontend_id, slug, difficulty, topic_slugs, paid) values
  (1, 'two-sum', 'Easy', array['array', 'hash-table'], false),
  (2, 'no-topic', 'Hard', '{}', false),
  (3, 'not-asked', 'Hard', array['array'], false);

select isnt_definer('public', 'get_catalog_topics', array['text[]'],
  'DATA-19 DGN-19 get_catalog_topics is SECURITY INVOKER: RLS of the catalog applies');
select ok(
  (select provolatile = 's' and 'search_path=""' = any(proconfig) from pg_proc
   where oid = 'public.get_catalog_topics(text[])'::regprocedure),
  'DATA-19 SEC-07 it is STABLE with an empty search_path');
select is(
  array(select r from unnest(array['anon', 'authenticated', 'public', 'service_role']) as r
        where has_function_privilege(r, 'public.get_catalog_topics(text[])', 'execute')),
  array['authenticated'], 'DATA-19 SEC-07 only authenticated can call it');

select tests.authenticate_as(tests.user_id('ida'));
select results_eq(
  $$ select slug, topic_slugs from public.get_catalog_topics(array['two-sum', 'unknown', 'no-topic', 'two-sum'])
     order by slug $$,
  $$ values ('no-topic', '{}'::text[]), ('two-sum', array['array', 'hash-table']) $$,
  'DATA-19 DGN-18 one row per known slug asked for; an unknown slug returns no row');
select is_empty($$ select * from public.get_catalog_topics('{}') $$, 'DATA-19 no slug, no row');
select is(
  (select count(*)::int from public.get_catalog_topics(
     array(select 'x' || n from generate_series(1, 19) as n) || 'two-sum'::text)),
  1, 'DATA-19 DGN-10 20 slugs are accepted');
select throws_ok(format('select * from public.get_catalog_topics(%L::text[])', a), '22023', 'INVALID_SLUGS',
  'DATA-19 it refuses ' || what)
from (values ('a null list', null::text[]), ('a null slug', array['secret-slug', null]),
             ('21 slugs', array(select 'secret-' || n from generate_series(1, 21) as n)),
             ('a list of lists', array[array['secret-slug'], array['two-sum']])) as v(what, a);
-- The whole error, as a log would keep it.
create function pg_temp.error_of(a text[])
returns text
language plpgsql
as $$
declare
  m text; d text; h text;
begin
  perform * from public.get_catalog_topics(a);
  return null;
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail, h = pg_exception_hint;
  return m || '|' || d || '|' || h;
end;
$$;
select unalike(pg_temp.error_of(a), '%secret%', 'DGN-43 the error never repeats a slug: ' || what)
from (values ('null slug', array['secret-slug', null]),
             ('21 slugs', array(select 'secret-' || n from generate_series(1, 21) as n)),
             ('list of lists', array[array['secret-slug'], array['two-sum']])) as v(what, a);
select isnt(pg_temp.error_of(null), null, 'DGN-43 error_of catches the refusal (no trivial pass above)');

select set_config('request.jwt.claims',
  json_build_object('sub', tests.user_id('ida'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select throws_ok($$ select * from public.get_catalog_topics(array['two-sum']) $$, 'PT401', 'NOT_AUTHENTICATED',
  'DATA-19 DGN-19 an anonymous sign-in is refused');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select * from public.get_catalog_topics(array['two-sum']) $$, 'PT401', 'NOT_AUTHENTICATED',
  'DATA-19 a request without a user is refused');
select tests.clear_authentication();
reset role;
select tests.authenticate_as_anon();
select throws_ok($$ select * from public.get_catalog_topics(array['two-sum']) $$, '42501', null,
  'DATA-19 a request without a session is refused');
select tests.clear_authentication();
reset role;
set local role service_role;
select throws_ok($$ select * from public.get_catalog_topics(array['two-sum']) $$, '42501', null,
  'DATA-19 service_role is refused: the server calls it with the user''s session');
reset role;

select * from finish();
rollback;
