-- Contract step of #391 (docs/process/release.md): drops the NeetCode columns that nothing uses
-- since 20261227200000_diagnosis_goal.sql. Spec: specs/v0/04-data-model.md DATA-19.
-- The table is empty in production. No function reads these columns (get_catalog_topics reads
-- slug and topic_slugs).
alter table public.problem_catalog
  drop constraint problem_catalog_neetcode_slug_check,
  drop column neetcode_150,
  drop column neetcode_250,
  drop column neetcode_slug;

comment on table public.problem_catalog is
  'LeetCode problem catalog (DATA-19): id, slug, difficulty, topic tags and paid flag. No problem '
  'text. Loaded and changed only by migrations (DGN-17).';
