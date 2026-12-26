-- Problem catalog, tables only (#319). Spec: specs/v2/01-diagnosis.md DGN-15..19;
-- specs/v0/04-data-model.md DATA-19.
--
-- Reference data of LeetCode problems for the diagnosis: which topics a problem has, its
-- difficulty, and its NeetCode 150/250 membership. No user data and no problem text (DGN-15).
-- Additive: nothing that exists today reads or writes these tables.
--
-- The tables are created EMPTY. The rows come in a later migration written by
-- scripts/catalog/build.ts (DGN-17), after the NeetCode terms are checked (V6).

-- ---------------------------------------------------------------------------------------------
-- DGN-15: topics (LeetCode tag slug and display name).
-- ---------------------------------------------------------------------------------------------
create table public.problem_topics (
  slug text primary key,
  name text not null,
  -- PROBLEM_SLUG_PATTERN, PROBLEM_SLUG_MAX (db-parity.test.ts keeps them equal)
  constraint problem_topics_slug_check check (
    char_length(slug) <= 100 and slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
  ),
  -- CATALOG_TOPIC_NAME_MAX
  constraint problem_topics_name_check check (char_length(name) between 1 and 60)
);

comment on table public.problem_topics is
  'LeetCode topic tags: slug and display name (DGN-15). Reference data, changed only by migrations.';

-- ---------------------------------------------------------------------------------------------
-- DGN-15, DGN-16: one row per LeetCode problem.
-- `neetcode_slug` is set only when NeetCode uses another slug for the same problem (D27). It is
-- read only by the diagnosis; time totals stay per site (PRB-11, PRB-19).
-- ---------------------------------------------------------------------------------------------
create table public.problem_catalog (
  frontend_id integer not null check (frontend_id > 0),
  slug text primary key,
  difficulty text not null,
  topic_slugs text[] not null default '{}',
  paid boolean not null,
  neetcode_150 boolean not null default false,
  neetcode_250 boolean not null default false,
  neetcode_slug text unique,
  constraint problem_catalog_slug_check check (
    char_length(slug) <= 100 and slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
  ),
  -- CATALOG_DIFFICULTIES
  constraint problem_catalog_difficulty_check check (difficulty in ('Easy', 'Medium', 'Hard')),
  -- An array column cannot have a foreign key: the shape is checked here, and that every topic
  -- exists in problem_topics is checked by the build script and by pgTAP on the shipped rows.
  -- The elements are joined with ',' and each part must be a slug. array_to_string skips
  -- nulls, so a null is refused on its own; comma count = elements - 1 refuses an element that
  -- itself contains ','.
  constraint problem_catalog_topic_slugs_check check (
    cardinality(topic_slugs) = 0
    or (
      array_ndims(topic_slugs) = 1
      and array_position(topic_slugs, null) is null
      and char_length(array_to_string(topic_slugs, ','))
          - char_length(replace(array_to_string(topic_slugs, ','), ',', '')) = cardinality(topic_slugs) - 1
      and array_to_string(topic_slugs, ',') ~ '^[a-z0-9]+(?:-[a-z0-9]+)*(?:,[a-z0-9]+(?:-[a-z0-9]+)*)*$'
    )
  ),
  constraint problem_catalog_neetcode_slug_check check (
    neetcode_slug is null
    or (
      char_length(neetcode_slug) <= 100
      and neetcode_slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
      and neetcode_slug <> slug
    )
  )
);

comment on table public.problem_catalog is
  'LeetCode problems: id, slug, difficulty, topics, paid flag, NeetCode 150/250 membership and '
  'NeetCode slug when it differs (DGN-15, DGN-16). No problem text, no user data. Changed only by '
  'migrations.';

-- ---------------------------------------------------------------------------------------------
-- DGN-19: every signed-in user may read all rows; no client may write. Same pattern as `plans`
-- (ENT-01): service_role loses its default write privileges too, so only a migration changes rows.
-- ---------------------------------------------------------------------------------------------
alter table public.problem_topics enable row level security;
alter table public.problem_topics force row level security;
alter table public.problem_catalog enable row level security;
alter table public.problem_catalog force row level security;

revoke all on table public.problem_topics, public.problem_catalog from public, anon, authenticated;
grant select on table public.problem_topics, public.problem_catalog to authenticated;
revoke insert, update, delete, truncate
  on table public.problem_topics, public.problem_catalog from service_role;

create policy problem_topics_select_all on public.problem_topics
  for select to authenticated
  using (true);
create policy problem_catalog_select_all on public.problem_catalog
  for select to authenticated
  using (true);

-- Same guard as the other tables: an anonymous sign-in carries role `authenticated` (disabled,
-- AUTH-01); refuse it anyway.
create policy problem_topics_no_anonymous on public.problem_topics
  as restrictive
  for all to authenticated
  using (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);
create policy problem_catalog_no_anonymous on public.problem_catalog
  as restrictive
  for all to authenticated
  using (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);
