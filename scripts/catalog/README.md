# Problem catalog build

Type: living · Owner: tech lead · Last reviewed: 2026-12-23 (#319)

Writes the data migration of `problem_topics` and `problem_catalog` ([DGN-15..17](../../specs/v2/01-diagnosis.md), DATA-19).

**Not run yet.** The first run waits for V6 (NeetCode terms, read by the product owner). Until then the tables are empty.

## Rules

- Run it by hand from a developer machine, rarely (for example monthly, or when slugs are missing). Never in CI, never on a user request.
- It sends one request of 100 problems every 3 seconds (about 42 requests) and reads only id, slug, difficulty, paid flag and topics. It never asks for titles or problem text.
- It stops at the first reply that is not a normal one (403, 429, a block page, a changed shape). Do not run it again on the same day.

## Steps

1. Write `neetcode.json` (keep it out of the repository): one entry per problem of the NeetCode 250. `list` is `150` for a problem that is also in the 150. Add `neetcode_slug` only when NeetCode uses another slug.

   ```json
   [
     { "slug": "two-sum", "list": 150, "neetcode_slug": "two-integer-sum" },
     { "slug": "concatenation-of-array", "list": 250 }
   ]
   ```

2. Run `node scripts/catalog/build.ts --neetcode neetcode.json --out supabase/migrations/<timestamp>_problem_catalog_data.sql`. It lists every problem it finds in the two lists and writes nothing when there is one.
3. Open a PR with the new migration. CI applies it and checks the rows (pgTAP `150_problem_catalog`).
