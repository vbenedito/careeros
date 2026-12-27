/**
 * DGN-17: builds the problem catalog data migration. Run by hand, rarely, from a developer
 * machine; never in CI and never on a user request. See scripts/catalog/README.md.
 *   node scripts/catalog/build.ts --out supabase/migrations/<timestamp>_problem_catalog_data.sql
 */
import { existsSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { buildCatalog, fetchQuestions, renderMigration } from "./catalog-lib.ts";

try {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  if (!values.out) throw new Error("usage: node scripts/catalog/build.ts --out <file.sql>");
  // Check everything local first: a mistake here must not cost a run against LeetCode.
  if (existsSync(values.out)) throw new Error(`${values.out} already exists`);
  const questions = await fetchQuestions({
    fetch,
    sleep: (ms) => sleep(ms),
    userAgent: "CareerOS-catalog-build (manual run)",
  });
  const catalog = buildCatalog(questions);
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
