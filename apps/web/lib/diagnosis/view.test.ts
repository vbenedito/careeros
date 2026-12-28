import { type Diagnosis, diagnose } from "@careeros/shared";
import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime } from "./time";
import { buildDiagnosisView, type DiagnosisViewInput, percent, topicRow } from "./view";

const NOW = new Date("2026-12-28T12:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

function diagnosis({
  imported = true,
  catalog = true,
  arraySolved = 40,
}: {
  imported?: boolean;
  catalog?: boolean;
  arraySolved?: number;
} = {}): Diagnosis {
  return diagnose({
    catalog: {
      problems: catalog ? [{ slug: "two-sum", topicSlugs: ["array", "hash-table"] }] : [],
    },
    import: imported
      ? {
          solved: { easy: 19, medium: 30, hard: 1, all: 50 },
          importedAt: "2026-12-27T01:00:00Z",
          topics: [
            { slug: "array", solved: arraySolved, lastAcceptedAt: ago(1) },
            { slug: "string", solved: 15, lastAcceptedAt: ago(34) },
          ],
        }
      : null,
    tracked: [],
    now: NOW,
    timeZone: "UTC",
    goal: 30,
  });
}

const view = (over: Partial<DiagnosisViewInput> = {}) =>
  buildDiagnosisView({
    diagnosis: diagnosis(),
    goal: 30,
    hasUsername: true,
    importEnabled: true,
    timeZone: "UTC",
    neetCode: true,
    trackingOffLabel: null,
    ...over,
  });

const row = (v: ReturnType<typeof view>, slug: string) => v.topics.find((t) => t.slug === slug);
const metric = (v: ReturnType<typeof view>, id: string) => v.metrics.find((m) => m.id === id);

describe("diagnosis view-model", () => {
  it("DGN-46 no username: a panel that asks for it, with a link to the Settings card", () => {
    const v = view({ diagnosis: diagnosis({ imported: false }), hasUsername: false });
    expect(v.setup?.title).toBe("Add your LeetCode username");
    expect(v.setup?.href).toBe("/settings#leetcode");
    expect(v.profile).toBeNull();
  });

  it("DGN-46 DGN-12 username but no import says so; with the import off both panels say that too", () => {
    const none = diagnosis({ imported: false });
    const on = view({ diagnosis: none }).setup;
    expect(on?.title).toBe("No LeetCode numbers yet");
    expect(on?.lines.join(" ")).toContain("Import your profile in Settings.");
    expect(on?.href).toBe("/settings#leetcode");
    for (const hasUsername of [true, false]) {
      const off = view({ diagnosis: none, hasUsername, importEnabled: false }).setup;
      expect(off?.lines).toContain("Importing from LeetCode is turned off for now.");
      expect(off?.lines.join(" ")).not.toContain("Import your profile");
    }
  });

  it("DGN-25 the strip: All first, then Easy, Medium, Hard, and the import date in the viewer's zone", () => {
    const v = view({ timeZone: "America/Sao_Paulo" });
    expect(v.setup).toBeNull();
    expect(v.profile?.cells.map((c) => `${c.label} ${c.value}`)).toEqual([
      "All 50",
      "Easy 19",
      "Medium 30",
      "Hard 1",
    ]);
    expect(v.profile?.note).toBe("Problems solved on LeetCode. Profile imported Dec 26, 2026.");
  });

  it("DGN-51 DGN-52 DGN-53 DGN-54 the four metrics, with singular and plural", () => {
    const v = view();
    expect(metric(v, "coverage")?.value).toBe("19 of 21 topics are gaps");
    expect(metric(v, "depth")?.value).toBe("1 of 21 topics reached its target");
    expect(metric(v, "difficulty")?.value).toBe("62% Medium or Hard");
    expect(metric(v, "difficulty")?.meaning).toBe(
      "The share of your solved problems that are Medium or Hard. CareerOS's guide: 50% or more.",
    );
    // Array (1 day) and its catalog neighbours have dates; String is stale.
    expect(metric(v, "recency")?.value).toBe("1 of 21 topics practiced in the last 30 days");
    const base = diagnosis();
    const with_ = (metrics: Partial<Diagnosis["metrics"]>) =>
      view({ diagnosis: { ...base, metrics: { ...base.metrics, ...metrics } } });
    expect(metric(with_({ coverage: { gaps: 1, total: 21 } }), "coverage")?.value).toBe(
      "1 of 21 topics is a gap",
    );
    expect(metric(with_({ depth: { reached: 7, total: 21 } }), "depth")?.value).toBe(
      "7 of 21 topics reached their target",
    );
    // 49.6% is below the good limit and must not read as 50%.
    expect(metric(with_({ difficulty: { mediumOrHardShare: 0.496 } }), "difficulty")?.value).toBe(
      "49% Medium or Hard",
    );
  });

  it("DGN-51 DGN-52 DGN-53 DGN-54 unknown says Not enough data, never 0", () => {
    const v = view({ diagnosis: diagnosis({ imported: false, catalog: false }) });
    expect(v.metrics.map((m) => m.value)).toEqual(Array(4).fill("Not enough data"));
  });

  it("DGN-21 DGN-22 DGN-48 solved against the target, above it, and the status words", () => {
    const v = view();
    expect(row(v, "array")?.solved.text).toBe("40 solved, target 30");
    expect(row(v, "array")?.status).toEqual({ word: "Strength", tone: "success" });
    expect(row(v, "string")?.solved.text).toBe("15 of 30 solved");
    expect(row(v, "string")?.status).toEqual({ word: "Steady", tone: "neutral" });
    expect(row(v, "graph")?.solved.text).toBe("0 of 15 solved");
    expect(row(v, "graph")?.status).toEqual({ word: "Gap", tone: "warning" });
  });

  it("DGN-21 DGN-48 no import: a dash with a text, and a status without colour", () => {
    const v = view({ diagnosis: diagnosis({ imported: false }) });
    expect(row(v, "array")?.solved).toEqual({ text: null, label: "Not imported yet" });
    expect(row(v, "array")?.status).toEqual({ word: "Not enough data", tone: null });
  });

  it("DGN-23 DGN-24 DGN-50 last practiced, the stale note, and practiced 0 against unknown", () => {
    const v = view();
    expect(row(v, "array")).toMatchObject({
      last: "1 day ago",
      staleNote: null,
      practiced: { text: "0" },
    });
    expect(row(v, "string")).toMatchObject({
      last: "34 days ago",
      staleNote: "Not practiced for a while",
    });
    expect(row(v, "graph")?.last).toBe("Not enough data");
    const [first] = diagnosis().topics;
    expect(topicRow({ ...(first as Diagnosis["topics"][number]), daysSince: 0 }).last).toBe(
      "Today",
    );
    const empty = view({ diagnosis: diagnosis({ catalog: false }) });
    expect(row(empty, "array")?.practiced).toEqual({ text: null, label: "Not available yet" });
  });

  it("DGN-23 the reason under the table; with an empty catalog an honest line instead", () => {
    const text = (v: ReturnType<typeof view>) => v.notes.map((n) => n.text).join(" ");
    expect(text(view())).toContain("Practiced counts the different LeetCode and NeetCode problems");
    expect(text(view())).toContain(
      "Your public LeetCode profile shows only your last 20 accepted problems.",
    );
    const empty = text(view({ diagnosis: diagnosis({ catalog: false }) }));
    expect(empty).toContain("Practice dates and practiced counts aren't available yet.");
    expect(empty).not.toContain("last 20");
  });

  it("DGN-27 the tracking line only when the setting is released and off, with its name", () => {
    expect(view().notes.map((n) => n.id)).not.toContain("tracking");
    const note = view({ trackingOffLabel: "Track coding problems" }).notes.find(
      (n) => n.id === "tracking",
    );
    expect(note?.text).toBe("The diagnosis sees more when problem tracking is on.");
    expect(note?.link).toEqual({
      href: "/settings#problems",
      label: "Turn on Track coding problems",
    });
    const empty = view({
      diagnosis: diagnosis({ catalog: false }),
      trackingOffLabel: "Track coding problems",
    }).notes.find((n) => n.id === "tracking");
    expect(empty?.text).toBe(
      "Problem tracking is off. When practiced counts are available, they will use the problems it tracks.",
    );
  });

  it("DGN-27 NeetCode is named only when its gate is live", () => {
    expect(view({ neetCode: false }).notes[0]?.text).toContain("different LeetCode problems");
    expect(view({ neetCode: false }).notes[0]?.text).not.toContain("NeetCode");
  });

  it("DGN-53 the percentage is the integer one for every pair up to 300", () => {
    const wrong: string[] = [];
    for (let t = 1; t <= 300; t++) {
      for (let n = 0; n <= t; n++) {
        const exact = (100 * n - ((100 * n) % t)) / t;
        if (percent(n / t) !== exact) wrong.push(`${n}/${t}`);
        if (2 * n < t && percent(n / t) >= 50) wrong.push(`${n}/${t} reads as half`);
      }
    }
    expect(wrong).toEqual([]);
    expect([percent(29 / 100), percent(57 / 100), percent(0.4999999)]).toEqual([29, 57, 49]);
  });

  it("DGN-55 the goal is stated", () => {
    expect(view({ goal: 50 }).goalText).toBe("Your goal is 50 solved problems per core topic.");
  });

  it("DASH-19 DGN-25 dates are written in the given zone, and UTC is named", () => {
    expect(formatDate("2026-12-27T01:00:00Z", "UTC")).toBe("Dec 27, 2026");
    expect(formatDate("2026-12-27T01:00:00Z", "America/Sao_Paulo")).toBe("Dec 26, 2026");
    expect(formatDateTime("2026-12-27T15:15:00Z", "UTC")).toMatch(/^Dec 27, 2026, 3:15\sPM UTC$/);
    expect(formatDateTime("2026-12-27T15:15:00Z", "America/Sao_Paulo")).toMatch(
      /^Dec 27, 2026, 12:15\sPM$/,
    );
  });
});
