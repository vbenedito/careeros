import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveStatus, PostStateSchema } from "../../packages/shared/src/posts.ts";
import {
  checkFile,
  checkFiles,
  formatResults,
  parseArgs,
  parseDates,
  parseSlugs,
} from "./validate-lib.ts";

describe("posts validate CLI (PST-09)", () => {
  it("PST-09 parses options and files, and rejects a bad call", () => {
    const args = parseArgs([
      "--slugs",
      "s.json",
      "--dates",
      "d.json",
      "--skip-past",
      "--now",
      "2030-01-01T00:00:00Z",
      "a.json",
      "b.json",
    ]);
    expect(args.files).toEqual(["a.json", "b.json"]);
    expect(args.skipPast).toBe(true);
    expect(args.now?.toISOString()).toBe("2030-01-01T00:00:00.000Z");
    expect(
      parseArgs(["--slugs", "s.json", "--dates", "d.json", "--post-time", "20:30", "a.json"])
        .postTime,
    ).toBe("20:30");
    expect(() =>
      parseArgs(["--slugs", "s.json", "--dates", "d.json", "--post-time", "25:00", "a.json"]),
    ).toThrow("HH:MM");
    const base = ["--slugs", "s.json", "--dates", "d.json"];
    expect(parseArgs([...base, "--base-time", "12:00", "a.json"]).baseTime).toBe("12:00");
    expect(parseArgs([...base, "a.json"]).baseTime).toBeNull();
    expect(() => parseArgs([...base, "--base-time", "noon", "a.json"])).toThrow("--base-time");
    expect(() => parseArgs(["a.json"])).toThrow("--slugs");
    expect(() => parseArgs(["--slugs", "s.json", "--dates", "d.json"])).toThrow("at least one");
    expect(() =>
      parseArgs(["--slugs", "s.json", "--dates", "d.json", "--bogus", "a.json"]),
    ).toThrow("unknown option");
    expect(() => parseArgs(["--slugs", "s.json", "a.json"])).toThrow("--dates");
    expect(args.datesFile).toBe("d.json");
    expect(() =>
      parseArgs(["--slugs", "s.json", "--dates", "d.json", "--now", "nope", "a.json"]),
    ).toThrow("ISO");
  });

  it("PST-09 P15 the check reads --base-time: a changed time fails with time-changed", () => {
    const text = (time: string) =>
      JSON.stringify({
        schema: 1,
        slug: "same-idea",
        date: "2030-01-01",
        time,
        timezone: "America/Sao_Paulo",
        pillar: "p",
        format: "f",
        video: {
          release: "post-2030-01-01-same-idea",
          asset: "2030-01-01-same-idea.mp4",
          sha256: "a".repeat(64),
        },
        music_license: "m",
        ai_label: false,
        platforms: {},
      });
    const context = { existingSlugs: [], now: new Date("2029-12-01T00:00:00Z"), baseTime: "19:00" };
    const path = "posts/2030/2030-01-01-same-idea.json";
    expect(checkFile(path, text("19:00"), context).failures).toEqual([]);
    expect(checkFile(path, text("12:00"), context).failures.map((f) => f.code)).toEqual([
      "time-changed",
    ]);
  });

  it("PST-09 reads the slugs file and checks one file's text", () => {
    expect(parseSlugs('["a-b"]')).toEqual(["a-b"]);
    expect(parseDates('["2030-01-01"]')).toEqual(["2030-01-01"]);
    expect(() => parseDates('["2030-1-1"]')).toThrow("YYYY-MM-DD");
    expect(() => parseDates("{}")).toThrow("YYYY-MM-DD");
    expect(() => parseSlugs('{"a":1}')).toThrow("array of strings");
    const context = { existingSlugs: [], now: new Date("2030-01-01T00:00:00Z") };
    expect(checkFile("posts/2030/x.json", "{oops", context).failures[0]?.message).toContain("JSON");
    expect(checkFile("posts/2030/x.json", "{}", context).failures.length).toBeGreaterThan(0);
  });

  it("PST-09 fails two records in one call that share a slug", () => {
    const record = (date: string) => {
      const stem = `${date}-same-idea`;
      return JSON.stringify({
        schema: 1,
        slug: "same-idea",
        date,
        time: "19:00",
        timezone: "America/Sao_Paulo",
        pillar: "p",
        format: "f",
        video: { release: `post-${stem}`, asset: `${stem}.mp4`, sha256: "a".repeat(64) },
        music_license: "m",
        ai_label: false,
        platforms: {},
      });
    };
    const context = { existingSlugs: [], now: new Date("2029-12-01T00:00:00Z") };
    const one = { path: "posts/2030/2030-01-01-same-idea.json", text: record("2030-01-01") };
    const two = { path: "posts/2030/2030-01-03-same-idea.json", text: record("2030-01-03") };
    expect(checkFiles([one], context)[0]?.failures).toEqual([]);
    const results = checkFiles([one, two], context);
    expect(results.map((r) => r.failures.map((f) => f.code))).toEqual([
      ["duplicate-slug"],
      ["duplicate-slug"],
    ]);
  });

  it("PST-09 P13 fails a record whose date another record already has", () => {
    const record = (slug: string) => {
      const stem = `2030-01-01-${slug}`;
      return JSON.stringify({
        schema: 1,
        slug,
        date: "2030-01-01",
        time: "19:00",
        timezone: "America/Sao_Paulo",
        pillar: "p",
        format: "f",
        video: { release: `post-${stem}`, asset: `${stem}.mp4`, sha256: "a".repeat(64) },
        music_license: "m",
        ai_label: false,
        platforms: {},
      });
    };
    const context = { existingSlugs: [], now: new Date("2029-12-01T00:00:00Z") };
    const one = { path: "posts/2030/2030-01-01-first-idea.json", text: record("first-idea") };
    const two = { path: "posts/2030/2030-01-01-second-idea.json", text: record("second-idea") };
    expect(checkFiles([one], context)[0]?.failures).toEqual([]);
    expect(
      checkFiles([one], { ...context, existingDates: ["2030-01-01"] })[0]?.failures.map(
        (f) => f.code,
      ),
    ).toEqual(["date-taken"]);
    const results = checkFiles([one, two], context);
    expect(results.map((r) => r.failures.map((f) => f.code))).toEqual([
      ["date-taken"],
      ["date-taken"],
    ]);
  });

  it("PST-09 prints a short result per file and a summary", () => {
    const text = formatResults([
      { path: "a.json", failures: [] },
      { path: "b.json", failures: [{ code: "link", message: "bad", platform: "tiktok" }] },
    ]);
    expect(text).toBe("OK   a.json\nFAIL b.json\n  - [link] (tiktok) bad\n1 of 2 record(s) failed");
    expect(formatResults([{ path: "a.json", failures: [] }])).toContain("1 record(s) valid");
  });
});

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("posts backfill record (PST-31)", () => {
  it("PST-31 backfill record passes validation with the past-time check off", () => {
    const result = checkFile(
      "posts/2026/2026-11-24-which-two-days.json",
      fixture("2026-11-24-which-two-days.json"),
      { existingSlugs: [], now: new Date("2026-12-08T00:00:00Z"), checkPast: false },
    );
    expect(result.failures).toEqual([]);
  });

  it("PST-31 backfill state passes PostStateSchema and every platform is published", () => {
    const state = PostStateSchema.parse(
      JSON.parse(fixture("2026-11-24-which-two-days.state.json")),
    );
    const record = JSON.parse(fixture("2026-11-24-which-two-days.json"));
    for (const platform of ["instagram", "tiktok", "youtube"] as const) {
      expect(effectiveStatus(record, state, platform)).toBe("published");
    }
  });
});

describe("posts validate CLI: video_spec (PST-38)", () => {
  const fixtures = resolve(import.meta.dirname, "../video/fixtures");
  const context = { existingSlugs: [], now: new Date("2029-12-01T00:00:00Z") };
  const records = readdirSync(fixtures).filter(
    (name) => name.endsWith(".json") && name !== "invalid-specs.json",
  );

  it("PST-38 the PR check passes the fixture record of every template", () => {
    expect(records.length).toBe(4);
    const files = records.map((name) => {
      const text = readFileSync(resolve(fixtures, name), "utf8");
      const stem = `${JSON.parse(text).date}-${JSON.parse(text).slug}`;
      return { path: `posts/${stem.slice(0, 4)}/${stem}.json`, text };
    });
    for (const result of checkFiles(files, context)) expect(result.failures).toEqual([]);
  });

  it("PST-38 the PR check fails an invalid video_spec with the video-spec code and the field", () => {
    const record = JSON.parse(readFileSync(resolve(fixtures, records[0] as string), "utf8"));
    const stem = `${record.date}-${record.slug}`;
    const bad = { ...record, video_spec: { ...record.video_spec, template: "run_code" } };
    const result = checkFile(`posts/2030/${stem}.json`, JSON.stringify(bad), context);
    expect(result.failures.map((f) => f.code)).toEqual(["video-spec"]);
    expect(result.failures[0]?.message).toContain("video_spec");
    expect(formatResults([result])).toContain("video-spec");
  });
});
