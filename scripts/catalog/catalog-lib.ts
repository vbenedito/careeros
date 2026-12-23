/**
 * Pure parts of the problem catalog build (DGN-15..17, DATA-19): join LeetCode's question list
 * with the NeetCode list, check everything, and write the SQL of a data migration. The network
 * part takes its `fetch` and `sleep` from the caller, so tests never reach LeetCode.
 */
import {
  CATALOG_TOPIC_NAME_MAX,
  type CatalogDifficulty,
  type LeetCodeQuestion,
  LeetCodeQuestionPageSchema,
  type NeetCodeEntry,
} from "../../packages/shared/src/catalog.ts";
import { PROBLEMS } from "../../packages/shared/src/constants.ts";

export const QUESTION_LIST_URL = "https://leetcode.com/graphql/";
export const PAGE_SIZE = 100;
/** DGN-17: "run slowly". About 42 pages, so a run takes about two and a half minutes. */
export const PAGE_DELAY_MS = 3000;
export const PAGE_TIMEOUT_MS = 20_000;
/** A list that grew past this is a surprise to look at, not to download. */
export const MAX_PAGES = 100;

/** DGN-15, DGN-17: minimal fields. No title, statement or statistics is requested. */
const QUERY = `query($skip:Int!,$limit:Int!){
  questionList(categorySlug:"", limit:$limit, skip:$skip, filters:{}){
    totalNum
    data{ questionFrontendId titleSlug difficulty isPaidOnly topicTags{ name slug } } } }`;

export interface CatalogRow {
  frontendId: number;
  slug: string;
  difficulty: CatalogDifficulty;
  topicSlugs: string[];
  paid: boolean;
  neetcode150: boolean;
  neetcode250: boolean;
  neetcodeSlug: string | null;
}
export interface Catalog {
  topics: { slug: string; name: string }[];
  problems: CatalogRow[];
}

export interface FetchDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  userAgent: string;
}

/**
 * Reads the whole public list, one page at a time. Any status other than 200, a body that is not
 * JSON, a reply with `errors` or an unexpected shape stops the run at once: no retry, nothing kept.
 */
export async function fetchQuestions(deps: FetchDeps): Promise<LeetCodeQuestion[]> {
  const questions: LeetCodeQuestion[] = [];
  let total: number | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    if (page > 0) await deps.sleep(PAGE_DELAY_MS);
    const response = await deps.fetch(QUESTION_LIST_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": deps.userAgent },
      body: JSON.stringify({
        query: QUERY,
        variables: { skip: page * PAGE_SIZE, limit: PAGE_SIZE },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
    if (response.status !== 200) {
      throw new Error(`page ${page + 1}: HTTP ${response.status}. Stopped; do not retry today.`);
    }
    let body: unknown;
    try {
      body = JSON.parse(await response.text());
    } catch {
      throw new Error(`page ${page + 1}: the reply is not JSON (a block page?). Stopped.`);
    }
    const parsed = LeetCodeQuestionPageSchema.safeParse(body);
    if (!parsed.success) {
      const where = parsed.error.issues[0]?.path.join(".") ?? "";
      throw new Error(`page ${page + 1}: unexpected reply at "${where}". Stopped.`);
    }
    const { totalNum, data } = parsed.data.data.questionList;
    // Pages are read by offset: a problem added or removed during the run shifts the next pages.
    if (total !== null && totalNum !== total) {
      throw new Error(
        `the list changed during the run (${total} to ${totalNum} problems). Stopped.`,
      );
    }
    total = totalNum;
    questions.push(...data);
    if (questions.length >= totalNum) return questions;
    if (data.length === 0) {
      throw new Error(`the list ended at ${questions.length} of ${totalNum} problems`);
    }
  }
  throw new Error(`more than ${MAX_PAGES} pages`);
}

const isSlug = (slug: string) =>
  slug.length <= PROBLEMS.PROBLEM_SLUG_MAX && PROBLEMS.PROBLEM_SLUG_PATTERN.test(slug);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** What can be checked in the NeetCode list alone, so before any request to LeetCode. */
export function neetcodeErrors(neetcode: readonly NeetCodeEntry[]): string[] {
  const errors: string[] = [];
  const slugs = new Set<string>();
  const links = new Set<string>();
  for (const { slug, neetcode_slug: other } of neetcode) {
    if (!isSlug(slug)) errors.push(`invalid slug in the NeetCode list: ${JSON.stringify(slug)}`);
    if (slugs.has(slug)) errors.push(`NeetCode problem listed twice: ${slug}`);
    slugs.add(slug);
    if (other === undefined || other === slug) continue;
    if (!isSlug(other)) errors.push(`invalid NeetCode slug: ${JSON.stringify(other)}`);
    if (links.has(other)) errors.push(`NeetCode slug used twice: ${other}`);
    links.add(other);
  }
  for (const list of [150, 250] as const) {
    const count = neetcode.filter((entry) => entry.list <= list).length;
    if (count !== list) errors.push(`the NeetCode ${list} has ${count} problems`);
  }
  return errors;
}

/** Joins the two lists. Throws one error that names every problem found. */
export function buildCatalog(
  questions: readonly LeetCodeQuestion[],
  neetcode: readonly NeetCodeEntry[],
): Catalog {
  const errors = neetcodeErrors(neetcode);
  const ids = new Set<string>();
  const topics = new Map<string, string>();
  const problems = new Map<string, CatalogRow>();

  for (const question of questions) {
    const slug = question.titleSlug;
    if (!isSlug(slug)) errors.push(`invalid LeetCode slug: ${JSON.stringify(slug)}`);
    if (problems.has(slug)) errors.push(`LeetCode slug listed twice: ${slug}`);
    if (ids.has(question.questionFrontendId)) {
      errors.push(`LeetCode id listed twice: ${question.questionFrontendId}`);
    }
    ids.add(question.questionFrontendId);
    for (const topic of question.topicTags) {
      const known = topics.get(topic.slug);
      if (known === undefined) {
        if (!isSlug(topic.slug)) errors.push(`invalid topic slug: ${JSON.stringify(topic.slug)}`);
        if (
          topic.name.length < 1 ||
          topic.name.length > CATALOG_TOPIC_NAME_MAX ||
          /\p{Cc}/u.test(topic.name)
        ) {
          errors.push(`invalid name of topic ${topic.slug}`);
        }
        topics.set(topic.slug, topic.name);
      } else if (known !== topic.name) {
        errors.push(`topic ${topic.slug} has two names`);
      }
    }
    problems.set(slug, {
      frontendId: Number(question.questionFrontendId),
      slug,
      difficulty: question.difficulty,
      topicSlugs: [...new Set(question.topicTags.map((topic) => topic.slug))].sort(compare),
      paid: question.isPaidOnly,
      neetcode150: false,
      neetcode250: false,
      neetcodeSlug: null,
    });
  }

  for (const entry of neetcode) {
    const problem = problems.get(entry.slug);
    if (!problem) {
      errors.push(`NeetCode problem not on LeetCode's list: ${entry.slug}`);
      continue;
    }
    problem.neetcode250 = true;
    problem.neetcode150 = entry.list === 150;
    const other = entry.neetcode_slug;
    if (other === undefined || other === entry.slug) continue;
    if (problems.has(other)) errors.push(`NeetCode slug is another LeetCode problem: ${other}`);
    problem.neetcodeSlug = other;
  }

  if (errors.length > 0) throw new Error(errors.join("\n"));
  return {
    topics: [...topics]
      .map(([slug, name]) => ({ slug, name }))
      .sort((a, b) => compare(a.slug, b.slug)),
    problems: [...problems.values()].sort(
      (a, b) => a.frontendId - b.frontendId || compare(a.slug, b.slug),
    ),
  };
}

const text = (value: string) => `'${value.replaceAll("'", "''")}'`;

/**
 * The data migration: a full snapshot that replaces every row, so a refresh is the same script
 * and a problem that left LeetCode leaves the catalog. No table references the catalog (DATA-19).
 */
export function renderMigration(catalog: Catalog, builtOn: string): string {
  const topics = catalog.topics.map((topic) => `  (${text(topic.slug)}, ${text(topic.name)})`);
  const problems = catalog.problems.map((p) => {
    const tags = text(`{${p.topicSlugs.join(",")}}`);
    const link = p.neetcodeSlug === null ? "null" : text(p.neetcodeSlug);
    return `  (${p.frontendId}, ${text(p.slug)}, ${text(p.difficulty)}, ${tags}, ${p.paid}, ${p.neetcode150}, ${p.neetcode250}, ${link})`;
  });
  return `-- Problem catalog data (DGN-15..17, DATA-19). Generated by scripts/catalog/build.ts on ${builtOn}:
-- do not edit by hand. ${catalog.problems.length} problems, ${catalog.topics.length} topics. A full snapshot: it replaces every row.
delete from public.problem_catalog;
delete from public.problem_topics;

insert into public.problem_topics (slug, name) values
${topics.join(",\n")};

insert into public.problem_catalog
  (frontend_id, slug, difficulty, topic_slugs, paid, neetcode_150, neetcode_250, neetcode_slug)
values
${problems.join(",\n")};
`;
}
