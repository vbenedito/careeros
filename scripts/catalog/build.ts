/**
 * DGN-17: builds the problem catalog data migration. Run by hand, rarely, from a developer
 * machine; never in CI and never on a user request. See scripts/catalog/README.md.
 *   node scripts/catalog/build.ts --neetcode neetcode.json \
 *     --out supabase/migrations/<timestamp>_problem_catalog_data.sql
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { NeetCodeListSchema } from "../../packages/shared/src/catalog.ts";
import { buildCatalog, fetchQuestions, neetcodeErrors, renderMigration } from "./catalog-lib.ts";

try {
  const { values } = parseArgs({
    options: { neetcode: { type: "string" }, out: { type: "string" } },
  });
  if (!values.neetcode || !values.out) {
    throw new Error("usage: node scripts/catalog/build.ts --neetcode <list.json> --out <file.sql>");
  }
  // Check everything local first: a mistake here must not cost a run against LeetCode.
  const neetcode = NeetCodeListSchema.parse(JSON.parse(readFileSync(values.neetcode, "utf8")));
  const mistakes = neetcodeErrors(neetcode);
  if (existsSync(values.out)) mistakes.push(`${values.out} already exists`);
  if (mistakes.length > 0) throw new Error(mistakes.join("\n"));
  const questions = await fetchQuestions({
    fetch,
    sleep: (ms) => sleep(ms),
    userAgent: "CareerOS-catalog-build (manual run)",
  });
  const catalog = buildCatalog(questions, neetcode);
  // `wx`: never overwrite a migration (AGENTS.md §3).
  writeFileSync(values.out, renderMigration(catalog, new Date().toISOString().slice(0, 10)), {
    flag: "wx",
  });
  process.stdout.write(
    `${catalog.problems.length} problems, ${catalog.topics.length} topics -> ${values.out}\n`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : "catalog build failed");
  process.exitCode = 1;
}
