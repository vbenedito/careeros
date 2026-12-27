import { describe, expect, it, vi } from "vitest";
import type { LeetCodeQuestion } from "../../packages/shared/src/catalog.ts";
import { DIAGNOSIS_TOPICS } from "../../packages/shared/src/topics.ts";
import {
  buildCatalog,
  fetchQuestions,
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
/** One question per diagnosis topic, so that no topic is missing. */
const allTopics = DIAGNOSIS_TOPICS.map(({ slug, name }, i) =>
  question(1000 + i, { topicTags: [{ slug, name }] }),
);
const complete = [...questions, ...allTopics];

describe("buildCatalog", () => {
  it("DGN-15 lists each topic once and sorts a problem's topics", () => {
    const tags = [
      { name: "Hash Table", slug: "hash-table" },
      { name: "Array", slug: "array" },
      { name: "Array", slug: "array" },
    ];
    const catalog = buildCatalog([question(1, { topicTags: tags }), ...complete.slice(1)]);
    expect(catalog.topics.filter((t) => ["array", "hash-table"].includes(t.slug))).toEqual([
      { slug: "array", name: "Array" },
      { slug: "hash-table", name: "Hash Table" },
    ]);
    expect(catalog.problems[0]?.topicSlugs).toEqual(["array", "hash-table"]);
  });

  it("DGN-17 DGN-22 fails and names every diagnosis topic that no problem has", () => {
    const without = complete.filter(
      (q) => !q.topicTags.some((t) => t.slug === "graph" || t.slug === "topological-sort"),
    );
    expect(() => buildCatalog(without)).toThrow(
      "no downloaded problem has the diagnosis topic: graph\n" +
        "no downloaded problem has the diagnosis topic: topological-sort",
    );
    expect(() => buildCatalog(complete)).not.toThrow();
  });

  it.each<[string, LeetCodeQuestion[], string]>([
    ["a bad slug", [...complete, question(300, { titleSlug: "Bad_Slug" })], "Bad_Slug"],
    ["a repeated id", [...complete, question(1, { titleSlug: "other" })], "id listed twice: 1"],
    [
      "a control character in a topic name",
      [...complete, question(300, { topicTags: [{ name: "A\u0000", slug: "nul" }] })],
      "invalid name of topic nul",
    ],
    ["a repeated slug", [...complete, question(1)], "listed twice: problem-1"],
    [
      "a topic with two names",
      [...complete, question(300, { topicTags: [{ name: "Arrays", slug: "array" }] })],
      "array has two names",
    ],
  ])("DGN-15 refuses %s", (_name, list, message) => {
    expect(() => buildCatalog(list)).toThrow(message);
  });

  it("DGN-17 reports every error of a run at once", () => {
    const bad = [...complete, question(300, { titleSlug: "A" }), question(301, { titleSlug: "B" })];
    expect(() => buildCatalog(bad)).toThrow(/"A"[\s\S]*"B"/);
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
          },
          { frontendId: 8, slug: "eight", difficulty: "Easy", topicSlugs: [], paid: false },
        ],
      },
      "2030-01-01",
    );
    expect(sql).toContain("('dijkstra', 'Dijkstra''s');");
    expect(sql).toContain("(7, 'seven', 'Hard', '{array,dijkstra}', true),");
    expect(sql).toContain("(8, 'eight', 'Easy', '{}', false);");
    expect(sql).not.toContain("neetcode");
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
