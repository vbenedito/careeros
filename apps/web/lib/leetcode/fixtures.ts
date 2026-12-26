/** Test only: invented LeetCode replies and a fake fetch. Never the real address. */
export const USERNAME = "zz_secret_user-9";

export const profileReply = {
  data: {
    matchedUser: {
      submitStatsGlobal: {
        acSubmissionNum: [
          { difficulty: "All", count: 4321 },
          { difficulty: "Easy", count: 2111 },
          { difficulty: "Medium", count: 1777 },
          { difficulty: "Hard", count: 433 },
        ],
      },
      tagProblemCounts: {
        advanced: [{ tagSlug: "dynamic-programming", problemsSolved: 917 }],
        intermediate: [{ tagSlug: "hash-table", problemsSolved: 611 }],
        fundamental: [
          { tagSlug: "array", problemsSolved: 1234 },
          { tagSlug: "string", problemsSolved: 0 },
        ],
      },
    },
  },
};

export const recentReply = {
  data: {
    recentAcSubmissionList: [
      { titleSlug: "two-sum", timestamp: "1767000000", title: "Two Sum", id: "998877" },
      { titleSlug: "valid-anagram", timestamp: "1766000000" },
      { titleSlug: "not-in-catalog", timestamp: "1768000000" },
      { titleSlug: "two-sum", timestamp: "1765000000" },
    ],
  },
};

export const catalogRows = [
  { slug: "two-sum", topic_slugs: ["array", "hash-table"] },
  { slug: "valid-anagram", topic_slugs: ["hash-table", "sorting"] },
];

export const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });

/** A fetch that answers the calls in order and records them. */
export function fakeFetch(...answers: (Response | Error | (() => Promise<Response>))[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const answer = answers[calls.length - 1];
    if (!answer) throw new Error("unexpected call");
    if (answer instanceof Error) throw answer;
    return typeof answer === "function" ? answer() : answer;
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

type Db = { data: unknown; error: unknown; status?: number };
const done = (data: unknown): Db => ({ data, error: null, status: 200 });

export const CLAIM = "11111111-1111-4111-8111-111111111111";

/**
 * Fake database clients: `replies` answers each rpc by name (an Error is thrown), `catalog` the
 * catalog read. `calls` records what reached them.
 */
export function fakeDatabase(
  replies: Record<string, Db | Error> = {},
  catalog: Db | Error = done(catalogRows),
) {
  const calls: [string, unknown][] = [];
  const answers: Record<string, Db | Error> = {
    begin_leetcode_import: done([
      { outcome: "ok", claim_id: CLAIM, username: USERNAME, next_allowed_at: null },
    ]),
    finish_leetcode_import: done(true),
    fail_leetcode_import: done(true),
    save_leetcode_username: done(null),
    remove_leetcode_username: done(null),
    ...replies,
  };
  const answer = async (value: Db | Error | undefined) => {
    if (!value) throw new Error("unexpected rpc");
    if (value instanceof Error) throw value;
    return value;
  };
  const client = {
    rpc: (name: string, args?: unknown) => {
      calls.push([name, args]);
      return answer(answers[name]);
    },
    from: (table: string) => ({
      select: (columns: string) => ({
        in: (column: string, values: string[]) => {
          calls.push([table, { columns, column, values }]);
          return answer(catalog);
        },
      }),
    }),
  };
  return { client, calls, names: () => calls.map(([name]) => name) };
}
