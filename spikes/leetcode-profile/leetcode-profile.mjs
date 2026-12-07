// Spike S1 (#316): can we read a public LeetCode profile without signing in?
// Run: node leetcode-profile.mjs <your-leetcode-username>
// Needs Node 18+ (built-in fetch). No dependencies. No cookies, no login.
// It makes about 45 small requests to leetcode.com in total, slowly.
// Full results go to a temp folder (path printed at the end). Paste only the SUMMARY block back.

import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const username = process.argv[2];
if (!username) {
  console.error("Usage: node leetcode-profile.mjs <leetcode-username>");
  process.exit(1);
}

const ENDPOINT = "https://leetcode.com/graphql/";
const HEADERS = {
  "Content-Type": "application/json",
  Referer: "https://leetcode.com/",
  "User-Agent": "CareerOS-spike-S1 (one-off test)",
};
// Spike output goes to stdout (the repo lint bans console.log).
const print = (...parts) => process.stdout.write(`${parts.join(" ")}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gql(name, query, variables) {
  const start = Date.now();
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ query, variables }),
    });
    const ms = Date.now() - start;
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON, e.g. a block page */
    }
    return {
      name,
      status: res.status,
      ms,
      ok: res.ok && json && !json.errors,
      errors: json?.errors?.map((e) => e.message) ?? null,
      data: json?.data ?? null,
      nonJsonStart: json ? null : text.slice(0, 200),
      rateHeaders: Object.fromEntries(
        [...res.headers].filter(([k]) => /rate|retry|limit|cf-|server/i.test(k)),
      ),
    };
  } catch (err) {
    return { name, status: 0, ms: Date.now() - start, ok: false, errors: [String(err)] };
  }
}

// 1. Profile data (all public, no login)
const Q = {
  profile: `query($u:String!){ matchedUser(username:$u){ username profile{ ranking } } }`,
  solvedByDifficulty: `query($u:String!){ matchedUser(username:$u){ submitStatsGlobal{ acSubmissionNum{ difficulty count } } } }`,
  solvedByTopic: `query($u:String!){ matchedUser(username:$u){ tagProblemCounts{
      advanced{ tagName tagSlug problemsSolved }
      intermediate{ tagName tagSlug problemsSolved }
      fundamental{ tagName tagSlug problemsSolved } } } }`,
  languages: `query($u:String!){ matchedUser(username:$u){ languageProblemCount{ languageName problemsSolved } } }`,
  recentAccepted: `query($u:String!,$n:Int!){ recentAcSubmissionList(username:$u, limit:$n){ title titleSlug timestamp } }`,
};

const results = {};
for (const [name, query] of Object.entries(Q)) {
  results[name] = await gql(name, query, { u: username, n: 100 });
  await sleep(1000);
}

// 2. Public question data for the catalog (topics + difficulty), first 100 problems only
const catalogQuery = `query($skip:Int!,$limit:Int!){
  problemsetQuestionList: questionList(categorySlug:"", limit:$limit, skip:$skip, filters:{}){
    total: totalNum
    questions: data{ questionFrontendId title titleSlug difficulty isPaidOnly topicTags{ name slug } } } }`;
results.catalog = await gql("catalog", catalogQuery, { skip: 0, limit: 100 });
await sleep(1000);

// 3. Gentle rate test: 30 sequential calls (300 ms apart), then 10 parallel calls
const seq = [];
for (let i = 0; i < 30; i++) {
  const r = await gql("seq", Q.profile, { u: username });
  seq.push({ status: r.status, ms: r.ms, ok: r.ok });
  if (r.status === 429 || r.status === 403) break; // stop early if blocked
  await sleep(300);
}
const par = (
  await Promise.all(Array.from({ length: 10 }, () => gql("par", Q.profile, { u: username })))
).map((r) => ({ status: r.status, ms: r.ms, ok: r.ok }));

// Save full output outside the repo
const dir = join(tmpdir(), "careeros-spike-s1");
mkdirSync(dir, { recursive: true });
const file = join(dir, `result-${Date.now()}.json`);
writeFileSync(file, JSON.stringify({ when: new Date().toISOString(), results, seq, par }, null, 2));

// Summary (safe to paste: counts and statuses only, no problem list)
const count = (o) => {
  const m = o?.data?.matchedUser;
  if (!m) return null;
  if (m.submitStatsGlobal) return m.submitStatsGlobal.acSubmissionNum;
  if (m.tagProblemCounts) {
    const t = m.tagProblemCounts;
    return {
      topics: [...t.advanced, ...t.intermediate, ...t.fundamental].length,
      sample: t.fundamental.slice(0, 3),
    };
  }
  if (m.languageProblemCount) return m.languageProblemCount.length + " languages";
  return "ok";
};
const summarize = (arr) => ({
  n: arr.length,
  statuses: arr.reduce((a, r) => {
    a[r.status] = (a[r.status] || 0) + 1;
    return a;
  }, {}),
  avgMs: Math.round(arr.reduce((a, r) => a + r.ms, 0) / (arr.length || 1)),
});

print("\n===== SUMMARY (paste this) =====");
print("node", process.version, "| time", new Date().toISOString());
for (const [name, r] of Object.entries(results)) {
  let extra = count(r);
  if (name === "recentAccepted") extra = r.data?.recentAcSubmissionList?.length ?? null;
  if (name === "catalog") {
    const c = r.data?.problemsetQuestionList;
    extra = c
      ? {
          total: c.total,
          got: c.questions.length,
          sample: c.questions[0] && {
            ...c.questions[0],
            topicTags: c.questions[0].topicTags.map((t) => t.slug),
          },
        }
      : null;
  }
  print(
    `- ${name}: HTTP ${r.status}, ${r.ms} ms, ok=${r.ok}`,
    r.errors ? `errors=${JSON.stringify(r.errors)}` : "",
    r.nonJsonStart ? `nonJson="${r.nonJsonStart.replace(/\s+/g, " ").slice(0, 120)}"` : "",
    extra !== null ? `-> ${JSON.stringify(extra)}` : "",
  );
}
print("- rate headers (first call):", JSON.stringify(results.profile.rateHeaders));
print("- sequential:", JSON.stringify(summarize(seq)));
print("- parallel:", JSON.stringify(summarize(par)));
print("Full output (keep local, do not commit):", file);
print("================================\n");
