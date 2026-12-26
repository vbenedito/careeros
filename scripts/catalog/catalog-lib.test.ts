import { describe, expect, it, vi } from "vitest";
import {
  type LeetCodeQuestion,
  type NeetCodeEntry,
  NeetCodeListSchema,
} from "../../packages/shared/src/catalog.ts";
import {
  buildCatalog,
  fetchQuestions,
  neetcodeErrors,
  PAGE_DELAY_MS,
  PAGE_SIZE,
  QUESTION_LIST_URL,
  renderMigration,
} from "./catalog-lib.ts";

const question = (id: number, extra: Partial<LeetCodeQuestion> = {}): LeetCodeQuestion => ({
  questionFrontendId: `${id}`,
  titleSlug: `problem-${id}`,
  difficulty: "Easy",
  isPaidOnly: false,
  topicTags: [{ name: "Array", slug: "array" }],
  ...extra,
});
const questions = Array.from({ length: 260 }, (_, i) => question(i + 1));
/** 150 problems of the 150 and 100 more of the 250. */
const neetcode: NeetCodeEntry[] = Array.from({ length: 250 }, (_, i) => ({
  slug: `problem-${i + 1}`,
  list: i < 150 ? 150 : 250,
}));
const withFirst = (entry: Partial<NeetCodeEntry>) => [
  { ...(neetcode[0] as NeetCodeEntry), ...entry },
  ...neetcode.slice(1),
];

describe("buildCatalog", () => {
  it("DGN-16 marks the 150 as part of the 250 and leaves other problems out of both", () => {
    const { problems } = buildCatalog(questions, neetcode);
    expect(problems.filter((p) => p.neetcode150)).toHaveLength(150);
    expect(problems.filter((p) => p.neetcode250)).toHaveLength(250);
    expect(problems[0]).toMatchObject({ neetcode150: true, neetcode250: true });
    expect(problems[200]).toMatchObject({ neetcode150: false, neetcode250: true });
    expect(problems[255]).toMatchObject({ neetcode150: false, neetcode250: false });
  });

  it("DGN-16 keeps the NeetCode slug only when it differs", () => {
    const link = (neetcode_slug: string) =>
      buildCatalog(questions, withFirst({ neetcode_slug })).problems[0]?.neetcodeSlug;
    expect(link("other-name")).toBe("other-name");
    expect(link("problem-1")).toBeNull();
  });

  it("DGN-15 lists each topic once and sorts a problem's topics", () => {
    const tags = [
      { name: "Hash Table", slug: "hash-table" },
      { name: "Array", slug: "array" },
      { name: "Array", slug: "array" },
    ];
    const catalog = buildCatalog(
      [question(1, { topicTags: tags }), ...questions.slice(1)],
      neetcode,
    );
    expect(catalog.topics).toEqual([
      { slug: "array", name: "Array" },
      { slug: "hash-table", name: "Hash Table" },
    ]);
    expect(catalog.problems[0]?.topicSlugs).toEqual(["array", "hash-table"]);
  });

  it.each<[string, LeetCodeQuestion[], NeetCodeEntry[], string]>([
    ["a bad slug", [...questions, question(300, { titleSlug: "Bad_Slug" })], neetcode, "Bad_Slug"],
    [
      "a repeated id",
      [...questions, question(1, { titleSlug: "other" })],
      neetcode,
      "id listed twice: 1",
    ],
    [
      "a control character in a topic name",
      [...questions, question(300, { topicTags: [{ name: "A\u0000", slug: "nul" }] })],
      neetcode,
      "invalid name of topic nul",
    ],
    ["a repeated slug", [...questions, question(1)], neetcode, "listed twice: problem-1"],
    [
      "a topic with two names",
      [...questions, question(300, { topicTags: [{ name: "Arrays", slug: "array" }] })],
      neetcode,
      "array has two names",
    ],
    ["a short NeetCode list", questions, neetcode.slice(1), "NeetCode 150 has 149"],
    ["an unknown problem", questions, withFirst({ slug: "gone" }), "not on LeetCode's list: gone"],
    ["a repeated entry", questions, withFirst({ slug: "problem-2" }), "listed twice: problem-2"],
    [
      "a NeetCode slug that is another LeetCode problem",
      questions,
      withFirst({ neetcode_slug: "problem-9" }),
      "another LeetCode problem: problem-9",
    ],
  ])("DGN-15 DGN-16 refuses %s", (_name, list, entries, message) => {
    expect(() => buildCatalog(list, entries)).toThrow(message);
  });

  it("DGN-17 finds mistakes of the NeetCode list on its own, before any request", () => {
    expect(neetcodeErrors(neetcode)).toEqual([]);
    expect(neetcodeErrors([{ slug: "Bad", list: 150 }])).toEqual([
      'invalid slug in the NeetCode list: "Bad"',
      "the NeetCode 150 has 1 problems",
      "the NeetCode 250 has 1 problems",
    ]);
  });

  it("DGN-17 reports every error of a run at once", () => {
    const bad = [
      ...questions,
      question(300, { titleSlug: "A" }),
      question(301, { titleSlug: "B" }),
    ];
    expect(() => buildCatalog(bad, neetcode)).toThrow(/"A"[\s\S]*"B"/);
  });
});

describe("NeetCodeListSchema", () => {
  it("DGN-15 refuses an unknown key, so no title or other text gets in", () => {
    expect(NeetCodeListSchema.safeParse([{ slug: "a", list: 150 }]).success).toBe(true);
    expect(NeetCodeListSchema.safeParse([{ slug: "a", list: 150, title: "A" }]).success).toBe(
      false,
    );
    expect(NeetCodeListSchema.safeParse([{ slug: "a", list: 75 }]).success).toBe(false);
  });
});

describe("renderMigration", () => {
  it("DATA-19 writes a full snapshot with escaped text", () => {
    const sql = renderMigration(
      {
        topics: [{ slug: "dijkstra", name: "Dijkstra's" }],
        problems: [
          {
            frontendId: 7,
            slug: "seven",
            difficulty: "Hard",
            topicSlugs: ["array", "dijkstra"],
            paid: true,
            neetcode150: false,
            neetcode250: true,
            neetcodeSlug: "lucky-seven",
          },
          {
            frontendId: 8,
            slug: "eight",
            difficulty: "Easy",
            topicSlugs: [],
            paid: false,
            neetcode150: false,
            neetcode250: false,
            neetcodeSlug: null,
          },
        ],
      },
      "2030-01-01",
    );
    expect(sql).toContain("('dijkstra', 'Dijkstra''s');");
    expect(sql).toContain(
      "(7, 'seven', 'Hard', '{array,dijkstra}', true, false, true, 'lucky-seven'),",
    );
    expect(sql).toContain("(8, 'eight', 'Easy', '{}', false, false, false, null);");
    expect(sql.indexOf("delete from public.problem_catalog;")).toBeLessThan(
      sql.indexOf("insert into"),
    );
  });
});

describe("fetchQuestions", () => {
  const page = (data: unknown[], totalNum: number) =>
    new Response(JSON.stringify({ data: { questionList: { totalNum, data } } }));
  const run = (replies: Response[]) => {
    const fetchMock = vi.fn<typeof fetch>(async () => replies.shift() as Response);
    const sleep = vi.fn(async () => {});
    return {
      fetchMock,
      sleep,
      result: fetchQuestions({ fetch: fetchMock, sleep, userAgent: "t" }),
    };
  };

  it("DGN-17 reads page by page with a pause between pages", async () => {
    const { fetchMock, sleep, result } = run([
      page(questions.slice(0, PAGE_SIZE), 101),
      page([question(101)], 101),
    ]);
    expect(await result).toHaveLength(101);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      QUESTION_LIST_URL,
      QUESTION_LIST_URL,
    ]);
    const skips = fetchMock.mock.calls.map(
      ([, init]) => JSON.parse(init?.body as string).variables.skip,
    );
    expect(skips).toEqual([0, PAGE_SIZE]);
    expect(sleep.mock.calls).toEqual([[PAGE_DELAY_MS]]);
  });

  it("DGN-17 stops when the list changes during the run", async () => {
    // One problem of page 1 was removed: page 2 now starts one later and would skip problem 101.
    const { result } = run([page(questions.slice(0, PAGE_SIZE), 102), page([question(102)], 101)]);
    await expect(result).rejects.toThrow("the list changed during the run");
  });

  it("DGN-15 asks for no title or text and drops fields it did not ask for", async () => {
    const { fetchMock, result } = run([page([{ ...question(1), content: "statement" }], 1)]);
    expect((await result)[0]).not.toHaveProperty("content");
    const { query } = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(query).not.toMatch(/\btitle\b|content|stats|hints|solution/i);
  });

  it.each<[string, Response]>([
    ["HTTP 403", new Response("{}", { status: 403 })],
    ["HTTP 429", new Response("{}", { status: 429 })],
    ["not JSON", new Response("<html>Just a moment...</html>")],
    [
      "unexpected reply",
      new Response(
        JSON.stringify({
          errors: [{}],
          data: { questionList: { totalNum: 1, data: [question(1)] } },
        }),
      ),
    ],
    ["unexpected reply", page([question(1, { difficulty: "Insane" as "Hard" })], 1)],
    ["the list ended at 0 of 5", page([], 5)],
  ])("DGN-17 stops at once without a retry: %s", async (message, reply) => {
    const { fetchMock, result } = run([reply]);
    await expect(result).rejects.toThrow(message);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
