/**
 * PST-09: pure parts of `scripts/posts/validate.ts` (argument parsing, one file's check, output).
 * No file system and no network here.
 */
import {
  type PostFailure,
  type ValidateRecordContext,
  validateRecord,
} from "../../packages/shared/src/posts.ts";

export interface CliArgs {
  slugsFile: string;
  /** P13: JSON array of the dates (`YYYY-MM-DD`) of the other records. */
  datesFile: string;
  files: string[];
  now: Date | null;
  skipPast: boolean;
  postTime: string | null;
  /** P15: the record's `time` in the first commit of its PR (see `time-changed`). */
  baseTime: string | null;
}

/** `--slugs <file.json> --dates <file.json> [--now <ISO>] [--post-time HH:MM] [--base-time HH:MM] [--skip-past] <record.json>...`; throws on a bad call. */
export function parseArgs(argv: readonly string[]): CliArgs {
  let slugsFile: string | null = null;
  let datesFile: string | null = null;
  let now: Date | null = null;
  let skipPast = false;
  let postTime: string | null = null;
  let baseTime: string | null = null;
  const files: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (
      arg === "--slugs" ||
      arg === "--dates" ||
      arg === "--now" ||
      arg === "--post-time" ||
      arg === "--base-time"
    ) {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      if (arg === "--slugs") slugsFile = value;
      else if (arg === "--dates") datesFile = value;
      else if (arg === "--base-time") {
        if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
          throw new Error("--base-time must be HH:MM");
        baseTime = value;
      } else if (arg === "--post-time") {
        if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
          throw new Error("--post-time must be HH:MM");
        postTime = value;
      } else {
        now = new Date(value);
        if (Number.isNaN(now.getTime())) throw new Error("--now must be an ISO 8601 date-time");
      }
    } else if (arg === "--skip-past") skipPast = true;
    else if (arg.startsWith("--")) throw new Error(`unknown option ${arg}`);
    else files.push(arg);
  }
  if (slugsFile === null) throw new Error("--slugs <file.json> is required");
  if (datesFile === null) throw new Error("--dates <file.json> is required");
  if (files.length === 0) throw new Error("give at least one record file");
  return { slugsFile, datesFile, files, now, skipPast, postTime, baseTime };
}

/** P13: the dates file is a JSON array of `YYYY-MM-DD` strings. */
export function parseDates(json: string): string[] {
  const data: unknown = JSON.parse(json);
  if (
    !Array.isArray(data) ||
    !data.every((item) => typeof item === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item))
  ) {
    throw new Error("the dates file must be a JSON array of YYYY-MM-DD strings");
  }
  return data;
}

/** The slugs file is a JSON array of strings. */
export function parseSlugs(json: string): string[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data) || !data.every((item) => typeof item === "string")) {
    throw new Error("the slugs file must be a JSON array of strings");
  }
  return data;
}

export interface FileResult {
  path: string;
  failures: PostFailure[];
}

export function checkFile(
  path: string,
  text: string,
  context: Omit<ValidateRecordContext, "path">,
): FileResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { path, failures: [{ code: "schema", message: "file is not valid JSON" }] };
  }
  return { path, failures: validateRecord(data, { ...context, path }) };
}

/** A string field of a record text, or null when it is not JSON with that string field. */
function fieldOf(text: string, field: "slug" | "date"): string | null {
  try {
    const data: unknown = JSON.parse(text);
    const value = (data as Record<string, unknown> | null)?.[field];
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

/** Checks several files in one call: a slug or a date (P13) shared by two files fails both. */
export function checkFiles(
  files: readonly { path: string; text: string }[],
  context: Omit<ValidateRecordContext, "path">,
): FileResult[] {
  const slugs = files.map((file) => fieldOf(file.text, "slug"));
  const dates = files.map((file) => fieldOf(file.text, "date"));
  const others = (list: (string | null)[], index: number): string[] =>
    list.filter((value, i): value is string => i !== index && value !== null);
  return files.map((file, index) =>
    checkFile(file.path, file.text, {
      ...context,
      existingSlugs: [...context.existingSlugs, ...others(slugs, index)],
      existingDates: [...(context.existingDates ?? []), ...others(dates, index)],
    }),
  );
}

export function formatResults(results: readonly FileResult[]): string {
  const lines: string[] = [];
  for (const { path, failures } of results) {
    lines.push(`${failures.length === 0 ? "OK  " : "FAIL"} ${path}`);
    for (const failure of failures) {
      const where = failure.platform ? ` (${failure.platform})` : "";
      lines.push(`  - [${failure.code}]${where} ${failure.message}`);
    }
  }
  const failed = results.filter((result) => result.failures.length > 0).length;
  lines.push(
    failed === 0
      ? `${results.length} record(s) valid`
      : `${failed} of ${results.length} record(s) failed`,
  );
  return lines.join("\n");
}
