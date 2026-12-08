/**
 * PST-09: check post record files without network or ffprobe (the asset checks stay with the
 * ops-repo workflow). Exit code 1 when any record fails.
 *   node scripts/posts/validate.ts --slugs existing-slugs.json --dates existing-dates.json \
 *     [--post-time (ignored since P15)] [--base-time 19:00] posts/2030/2030-01-01-a-b.json
 */
import { readFileSync } from "node:fs";
import { checkFiles, formatResults, parseArgs, parseDates, parseSlugs } from "./validate-lib.ts";

try {
  const args = parseArgs(process.argv.slice(2));
  const existingSlugs = parseSlugs(readFileSync(args.slugsFile, "utf8"));
  const existingDates = parseDates(readFileSync(args.datesFile, "utf8"));
  const results = checkFiles(
    args.files.map((path) => ({ path, text: readFileSync(path, "utf8") })),
    {
      existingSlugs,
      existingDates,
      now: args.now ?? new Date(),
      checkPast: !args.skipPast,
      ...(args.baseTime === null ? {} : { baseTime: args.baseTime }),
    },
  );
  process.stdout.write(`${formatResults(results)}\n`);
  process.exitCode = results.some((result) => result.failures.length > 0) ? 1 : 0;
} catch (error) {
  console.error(error instanceof Error ? error.message : "validate failed");
  process.exitCode = 2;
}
