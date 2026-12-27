# Problem catalog build

Type: living · Owner: tech lead · Last reviewed: 2026-12-27 (#391)

Writes the data migration of `problem_topics` and `problem_catalog` ([DGN-15..17](../../specs/v2/01-diagnosis.md), DATA-19).

**Not run yet** (#319). Until then the tables are empty; the diagnosis works without them, but shows no practised counts and no dates at all: tracked problems and imported submissions both get their topics from the catalog. After the load, a user must import again to get imported dates.

## Rules

- Run it by hand from a developer machine, rarely (for example monthly, or when slugs are missing). Never in CI, never on a user request.
- It sends one request of 100 problems every 3 seconds (about 42 requests) and reads only id, slug, difficulty, paid flag and topics. It never asks for titles or problem text.
- It stops at the first reply that is not a normal one (403, 429, a block page, a changed shape). Do not run it again on the same day.

## Steps

1. Run `node scripts/catalog/build.ts --out supabase/migrations/<timestamp>_problem_catalog_data.sql`. It lists every mistake it finds and writes nothing when there is one.
2. It fails when a topic of the diagnosis ([`topics.ts`](../../packages/shared/src/topics.ts), DGN-22) is on no downloaded problem, and names the slug. The slug is wrong: fix it there and in any stored data that uses it, then run the script again.
3. Open a PR with the new migration. CI applies it and checks the rows (pgTAP `150_problem_catalog`).
