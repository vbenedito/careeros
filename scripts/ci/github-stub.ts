/**
 * CI-only stand-in for the GitHub REST API that /admin reads (ADM-08, ADM-12), so TEST-01 can
 * render the page with tables and a diagram without the private ledger. Usage:
 *   OPS_LEDGER_TOKEN=<token> node scripts/ci/github-stub.ts <port>
 * It listens on 127.0.0.1 only and answers 401 unless the request carries `Bearer <token>`, so
 * the dashboard's token handling is still exercised. Every value below is invented (dates in
 * the last 14 days relative to the run, issue numbers that do not exist): nothing here comes from
 * the private ledger. Long goals, file names and skills are deliberate: they stress the tables' and
 * charts' width. The sessions span all six kinds of work and several models and days, and the six
 * workflows of ADM-18 answer with a mix of statuses (and the four posts workflows of RDS-31 (4)
 * all pass), so the screenshots show filled charts.
 *
 * RDS-52, RDS-54: it also answers the two admin post actions (PUT contents, POST labels) when the
 * request carries `Bearer <OPS_POSTS_WRITE_TOKEN>` (default: the ledger token), and keeps the
 * written record, the new head SHA and the labels in memory. Test helpers without a token:
 * `GET /__stub/writes` (the writes so far), `POST /__stub/bump/<pr>` (a change on GitHub: a new
 * head SHA) and `POST /__stub/reset`.
 */
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const port = Number(process.argv[2]);
const token = process.env.OPS_LEDGER_TOKEN;
const writeToken = process.env.OPS_POSTS_WRITE_TOKEN?.trim() || token;
if (!Number.isInteger(port) || port < 1024 || !token) {
  console.error("usage: OPS_LEDGER_TOKEN=<token> node scripts/ci/github-stub.ts <port>");
  process.exit(2);
}

const LEDGER = "/repos/vbenedito/careeros-ops/git";
const PUBLIC = "/repos/vbenedito/careeros";
const LONG_FILE = `apps/web/components/dashboard/${"very-long-directory-name-".repeat(4)}panel.tsx`;

const agent = (over: Record<string, unknown>) => ({
  model: "sonnet",
  work: "author",
  kind: "code",
  issue: null,
  pr: null,
  tokens: 0,
  minutes: null,
  rounds: 1,
  findings: null,
  files: [],
  skills: [],
  ...over,
});

/** The current date in America/Sao_Paulo, as the page computes "today" (ADM-10a). */
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
/** The date `n` days before today (calendar arithmetic), as YYYY-MM-DD. */
const daysAgo = (n: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const id = (n: number, suffix: string) => `${daysAgo(n)}-${suffix}`;

const sessions = [
  {
    schema: 1,
    session: id(5, "a"),
    date: daysAgo(5),
    goal: "Fixture session with a deliberately long goal sentence so the goal column has to wrap inside its own table box on a phone",
    corrects: null,
    main: { tokens: 120000, measure: "estimate" },
    agents: [
      agent({
        issue: 7001,
        pr: 7101,
        tokens: 40000,
        files: [LONG_FILE, "docs/a.md"],
        skills: ["design-skills:accessibility-audit", "x:one"],
      }),
      agent({ model: "opus", issue: 7001, pr: 7101, tokens: 90000, files: ["docs/b.md"] }),
      agent({
        work: "review",
        issue: 7001,
        pr: 7101,
        tokens: 30000,
        rounds: 2,
        findings: { high: 1, medium: 2 },
      }),
      agent({ model: "haiku", tokens: 500 }),
    ],
  },
  {
    schema: 1,
    session: id(4, "a"),
    date: daysAgo(4),
    goal: "Second fixture session",
    corrects: id(5, "a"),
    main: { tokens: null, measure: "estimate" },
    agents: [
      agent({ model: "haiku", issue: 7001, tokens: 1000, skills: ["x:one"] }),
      agent({
        model: "opus",
        work: "review",
        issue: 7002,
        pr: 7102,
        tokens: 20000,
        rounds: 3,
        findings: { high: 0, medium: 1 },
      }),
      agent({ issue: 7002, pr: 7102, tokens: 8000, files: ["specs/z.md"] }),
    ],
  },
  {
    schema: 1,
    session: id(13, "a"),
    date: daysAgo(13),
    goal: "Fixture ideas session",
    corrects: null,
    main: { tokens: 60000, measure: "measured" },
    agents: [
      agent({ model: "opus", kind: "ideas", tokens: 70000, skills: ["x:brainstorm", "x:one"] }),
      agent({ kind: "ideas", tokens: 25000, skills: ["x:brainstorm"] }),
    ],
  },
  {
    schema: 1,
    session: id(9, "a"),
    date: daysAgo(9),
    goal: "Fixture docs and marketing session",
    corrects: null,
    main: { tokens: 90000, measure: "estimate" },
    agents: [
      agent({ kind: "docs", issue: 7003, tokens: 35000, skills: ["x:docs", "x:one"] }),
      agent({ model: "haiku", kind: "docs", tokens: 4000 }),
      agent({
        model: "opus",
        kind: "marketing",
        tokens: 52000,
        skills: ["x:copy", "x:seo", "x:one", "x:brand", "x:copy"],
      }),
      agent({ kind: "video", tokens: 18000, skills: ["x:video"] }),
    ],
  },
  {
    schema: 1,
    session: id(2, "a"),
    date: daysAgo(2),
    goal: "Fixture post and code session",
    corrects: null,
    main: { tokens: 150000, measure: "estimate" },
    agents: [
      agent({ kind: "post", tokens: 9000, skills: ["x:post"] }),
      agent({ model: "opus", issue: 7004, pr: 7103, tokens: 110000, skills: ["x:one", "x:two"] }),
      agent({ model: "haiku", issue: 7004, tokens: 3000, skills: ["x:two"] }),
      agent({ issue: 7004, tokens: 26000, skills: ["x:three", "x:four"] }),
    ],
  },
  {
    schema: 1,
    session: id(0, "a"),
    date: daysAgo(0),
    goal: "Fixture session of today",
    corrects: null,
    main: { tokens: 40000, measure: "estimate" },
    agents: [agent({ issue: 7004, tokens: 15000, skills: ["x:one"] })],
  },
];

const blobs = new Map<string, string>();
const file = (path: string, body: unknown) => {
  const text = JSON.stringify(body);
  const sha = createHash("sha1").update(text).digest("hex");
  blobs.set(sha, text);
  return { path, type: "blob", sha };
};

/** ADM-21: invented posts (no real URL or id). One is live on Instagram, one is scheduled. */
const postEntry = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  caption: "Fixture caption",
  hashtags: ["#fixture"],
  link: null,
  alt_text: null,
  text_version: "Fixture text",
  ...extra,
});
const postRecord = (date: string, slug: string, title: string) => ({
  schema: 1,
  slug,
  date,
  time: "19:00",
  timezone: "America/Sao_Paulo",
  pillar: "your-real-week",
  format: "chart",
  video: { release: `post-${date}-${slug}`, asset: `${date}-${slug}.mp4`, sha256: "b".repeat(64) },
  music_license: "original:careeros_music:1",
  ai_label: false,
  platforms: { instagram: postEntry("ready"), youtube: postEntry("ready", { title }) },
});
const postFiles = [
  file(
    "posts/2030/2030-01-02-fixture-live.json",
    postRecord("2030-01-02", "fixture-live", "Fixture live post"),
  ),
  file(
    "posts/2030/2030-01-09-fixture-next.json",
    postRecord("2030-01-09", "fixture-next", "Fixture next post"),
  ),
  file("posts-state/2030/2030-01-02-fixture-live.json", {
    schema: 1,
    platforms: {
      instagram: {
        status: "published",
        attempts: 1,
        platform_id: "fixture-id",
        url: "https://example.test/p/fixture-live",
        published_at: "2030-01-02T22:03:00.000Z",
        issue: null,
        error: null,
        metrics: null,
      },
    },
  }),
  file("posts-state/tokens.json", { schema: 1, checked_on: "2030-01-02" }),
];

/**
 * RDS-31: dated relative to the stub's start (São Paulo days), so the Overview has something in
 * Today, Next 7 days and Failures. Today: Instagram live, TikTok private and published, YouTube
 * failed with HTTP 400. Yesterday: a failed Instagram post. In two days: a scheduled post.
 */
const spDay = (offset: number) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
};
const stateEntry = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  attempts: 1,
  platform_id: "fixture-id",
  url: null,
  published_at: null,
  issue: null,
  error: null,
  metrics: null,
  ...extra,
});
const rel = (offset: number, slug: string, title: string) => {
  const date = spDay(offset);
  const record = postRecord(date, slug, title);
  record.platforms = {
    ...record.platforms,
    tiktok: postEntry("ready"),
  } as typeof record.platforms;
  return { date, record };
};
const postToday = rel(0, "fixture-postToday", "Fixture postToday post");
const yesterday = rel(-1, "fixture-yesterday", "Fixture yesterday post");
const soon = rel(2, "fixture-soon", "Fixture soon post");
postFiles.push(
  file(
    `posts/${postToday.date.slice(0, 4)}/${postToday.date}-fixture-postToday.json`,
    postToday.record,
  ),
  file(`posts-state/${postToday.date.slice(0, 4)}/${postToday.date}-fixture-postToday.json`, {
    schema: 1,
    platforms: {
      instagram: stateEntry("published", {
        url: "https://example.test/p/fixture-postToday",
        published_at: new Date().toISOString(),
      }),
      tiktok: stateEntry("published", { published_at: new Date().toISOString() }),
      youtube: stateEntry("failed", { error: { http_status: 400, code: "fixture_error" } }),
    },
  }),
  file(
    `posts/${yesterday.date.slice(0, 4)}/${yesterday.date}-fixture-yesterday.json`,
    yesterday.record,
  ),
  file(`posts-state/${yesterday.date.slice(0, 4)}/${yesterday.date}-fixture-yesterday.json`, {
    schema: 1,
    platforms: { instagram: stateEntry("failed", { error: { http_status: 429, code: "rate" } }) },
  }),
  file(`posts/${soon.date.slice(0, 4)}/${soon.date}-fixture-soon.json`, soon.record),
);

const tree = [...sessions.map((s) => file(`ledger/${s.session}.json`, s)), ...postFiles];

const HEAD = "a".repeat(40);
const issues = [
  { number: 7001, title: "Fixture issue that is done", state: "closed", labels: ["v1"] },
  { number: 7002, title: "Fixture issue waiting for approval", state: "open", labels: ["v1"] },
  { number: 7003, title: "Fixture blocked issue", state: "open", labels: ["v1", "blocked"] },
  {
    number: 7004,
    title: `Fixture open issue ${"with-a-very-long-unbroken-title-".repeat(3)}`,
    state: "open",
    labels: ["v1"],
  },
];
const pulls = [
  {
    number: 7101,
    state: "closed",
    draft: false,
    merged_at: "2030-01-02T12:00:00Z",
    body: "Closes #7001",
    head: { sha: "b".repeat(40) },
  },
  {
    number: 7102,
    state: "open",
    draft: false,
    merged_at: null,
    body: "Closes #7002",
    head: { sha: HEAD },
  },
];
const checkRuns = {
  check_runs: [
    { name: "Lint, typecheck, test, build", conclusion: "success" },
    { name: "Database (Supabase in Docker)", conclusion: "success" },
  ],
};

/** ADM-18: the last completed run of each workflow on main; a mix of statuses, ages in hours. */
const hoursAgo = (h: number) =>
  `${new Date(Date.now() - h * 3_600_000).toISOString().slice(0, 19)}Z`;
const completed = (conclusion: string, hours: number) => ({
  status: "completed",
  conclusion,
  updated_at: hoursAgo(hours),
});
const WORKFLOW_RUNS: Record<string, { latest: unknown | null; success?: unknown | null }> = {
  // Passing, 3 hours old (limit 36 hours).
  "smoke.yml": { latest: completed("success", 3) },
  // Older than its limit: Stale.
  "health.yml": { latest: completed("success", 40) },
  // A failed run after a good one: Failing, with "last good backup 3 days ago".
  "backup.yml": { latest: completed("failure", 2), success: completed("success", 72) },
  // Never ran: No run yet.
  "migrate.yml": { latest: null },
  "ci.yml": { latest: completed("success", 1) },
  // Cancelled.
  "codeql.yml": { latest: completed("cancelled", 120) },
};

/** RDS-31 (4): the posts workflows of the ops repository, all passing at different ages. */
const OPS_WORKFLOW_RUNS: Record<string, { latest: unknown | null; success?: unknown | null }> = {
  "posts-publish.yml": { latest: completed("success", 5) },
  "posts-auto-merge.yml": { latest: completed("success", 7) },
  "posts-daily.yml": { latest: completed("success", 10) },
  "posts-pr.yml": { latest: completed("success", 30) },
};

/**
 * RDS-41: open record PRs in the ops repository, dated in the future so they are Upcoming. 8101:
 * check passed and approved. 8102: the same with the `hold` label. 8103: check pending, no
 * approval. 8104: a record that is not valid JSON (named as invalid). 8105: not a post PR.
 */
const OPS = "/repos/vbenedito/careeros-ops";
const REVIEW_MARKER = "<!-- posts-marketing-review: approved -->";
const prSha = (n: number) => createHash("sha1").update(`stub-pr-${n}`).digest("hex");
const prRecord = (n: number, offset: number, slug: string, title: string) => {
  const date = spDay(offset);
  const record = postRecord(date, slug, title);
  record.platforms = {
    ...record.platforms,
    tiktok: postEntry("draft"),
  } as typeof record.platforms;
  return {
    number: n,
    date,
    stem: `${date}-${slug}`,
    path: `posts/${date.slice(0, 4)}/${date}-${slug}.json`,
    body: JSON.stringify(record),
  };
};
const openPrs = [
  {
    ...prRecord(8101, 3, "fixture-open-pr", "Fixture open PR post"),
    labels: [],
    check: "success",
    approved: true,
  },
  {
    ...prRecord(8102, 4, "fixture-held-pr", "Fixture held PR post"),
    labels: ["hold"],
    check: "success",
    approved: true,
  },
  {
    ...prRecord(8103, 5, "fixture-pending-pr", "Fixture pending PR post"),
    labels: [],
    check: "pending",
    approved: false,
  },
  {
    ...prRecord(8104, 6, "fixture-bad-pr", "Fixture bad PR post"),
    body: "{ not json",
    labels: [],
    check: "pending",
    approved: false,
  },
];
/** RDS-52, RDS-54: the mutable part of each PR (head, record text, labels), reset by /__stub/reset. */
type PrState = { head: string; body: string; labels: string[]; check: string; approved: boolean };
let prState = new Map<number, PrState>();
const writesLog: { method: string; path: string }[] = [];
const resetPrs = () => {
  prState = new Map(
    openPrs.map((p) => [
      p.number,
      {
        head: prSha(p.number),
        body: p.body,
        labels: [...p.labels],
        check: p.check,
        approved: p.approved,
      },
    ]),
  );
  writesLog.length = 0;
};
resetPrs();
const prByNumber = new Map(openPrs.map((p) => [p.number, p]));
const prOfHead = (sha: string) =>
  openPrs.find((p) => prState.get(p.number)?.head === sha) ??
  // An earlier head of a PR (before a write): its statuses stay readable.
  openPrs.find((p) => prSha(p.number) === sha);
const blobSha = (text: string) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(text)}\0${text}`)
    .digest("hex");
const pullJson = (p: (typeof openPrs)[number]) => {
  const st = prState.get(p.number);
  return {
    number: p.number,
    state: "open",
    title: `post: ${p.stem}`,
    html_url: `https://github.com/vbenedito/careeros-ops/pull/${p.number}`,
    created_at: hoursAgo(5),
    merged_at: null,
    labels: (st?.labels ?? []).map((name) => ({ name })),
    head: {
      sha: st?.head ?? prSha(p.number),
      ref: `post/${p.stem}`,
      repo: { full_name: "vbenedito/careeros-ops" },
    },
    base: { ref: "main" },
  };
};
/** RDS-54: the merged record PR of the scheduled 2030 post on `main` (Stop this post on a merged post). */
const MERGED_PR = {
  number: 8100,
  state: "closed",
  title: "post: 2030-01-09-fixture-next",
  html_url: "https://github.com/vbenedito/careeros-ops/pull/8100",
  created_at: hoursAgo(30),
  merged_at: hoursAgo(20),
  merge_commit_sha: prSha(8097),
  base: { ref: "main" },
  labels: [] as { name: string }[],
  head: {
    sha: prSha(8100),
    ref: "post/2030-01-09-fixture-next",
    repo: { full_name: "vbenedito/careeros-ops" },
  },
};
const openPrList = () => [
  ...openPrs.map(pullJson),
  {
    number: 8105,
    title: "chore: not a post",
    html_url: "https://github.com/vbenedito/careeros-ops/pull/8105",
    created_at: hoursAgo(6),
    labels: [],
    head: { sha: prSha(8105) },
  },
];

const readBody = (req: import("node:http").IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
    });
    req.on("end", () => resolve(data));
  });

const json = (res: import("node:http").ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const path = url.pathname;
  if (path === "/health") return json(res, 200, { ok: true });
  // Test helpers (loopback only, CI only).
  if (path === "/__stub/writes") return json(res, 200, writesLog);
  if (path === "/__stub/reset" && req.method === "POST") {
    resetPrs();
    return json(res, 200, { ok: true });
  }
  const bump = /^\/__stub\/bump\/(\d+)$/.exec(path);
  if (bump && req.method === "POST") {
    const st = prState.get(Number(bump[1]));
    if (!st) return json(res, 404, {});
    st.head = createHash("sha1").update(`${st.head}-bumped`).digest("hex");
    return json(res, 200, { head: st.head });
  }
  const auth = req.headers.authorization;
  if (req.method === "PUT" || req.method === "POST") {
    if (auth !== `Bearer ${writeToken}`) return json(res, 401, { message: "Bad credentials" });
    const body = JSON.parse((await readBody(req)) || "{}") as Record<string, unknown>;
    const labelled = new RegExp(`^${OPS}/issues/(\\d+)/labels$`).exec(path);
    if (req.method === "POST" && labelled) {
      const n = Number(labelled[1]);
      const st = prState.get(n);
      if (!st && n !== MERGED_PR.number) return json(res, 404, { message: "Not Found" });
      writesLog.push({ method: "POST", path });
      const names = (body.labels as string[]) ?? [];
      if (st) st.labels = [...new Set([...st.labels, ...names])];
      return json(
        res,
        200,
        names.map((name) => ({ name })),
      );
    }
    if (req.method === "PUT" && path.startsWith(`${OPS}/contents/`)) {
      const pr = openPrs.find((p) => path === `${OPS}/contents/${p.path}`);
      const st = pr && prState.get(pr.number);
      if (!pr || !st || body.branch !== `post/${pr.stem}`)
        return json(res, 404, { message: "Not Found" });
      if (body.sha !== blobSha(st.body)) return json(res, 409, { message: "sha does not match" });
      writesLog.push({ method: "PUT", path });
      st.body = Buffer.from(String(body.content), "base64").toString("utf8");
      st.head = createHash("sha1").update(`${st.head}-${st.body}`).digest("hex");
      st.check = "pending";
      return json(res, 200, { content: { sha: blobSha(st.body) }, commit: { sha: st.head } });
    }
    return json(res, 405, {});
  }
  if (req.method !== "GET") return json(res, 405, {});
  // Reads: the ledger token, or the write token (the write routes re-read the PR with it).
  if (auth !== `Bearer ${token}` && auth !== `Bearer ${writeToken}`)
    return json(res, 401, { message: "Bad credentials" });
  if (path === `${LEDGER}/trees/main`) return json(res, 200, { truncated: false, tree });
  const blob = path.startsWith(`${LEDGER}/blobs/`)
    ? blobs.get(path.slice(`${LEDGER}/blobs/`.length))
    : undefined;
  if (blob !== undefined) {
    res.writeHead(200, { "content-type": "application/vnd.github.raw+json" });
    return res.end(blob);
  }
  if (path === `${OPS}/pulls`)
    return json(res, 200, url.searchParams.get("state") === "closed" ? [MERGED_PR] : openPrList());
  // RDS-54: the scheduler's way to the merged PR of a record (last commit on main, then its PRs).
  if (path === `${OPS}/commits` && url.searchParams.get("sha") === "main")
    return json(
      res,
      200,
      url.searchParams.get("path") === "posts/2030/2030-01-09-fixture-next.json"
        ? [{ sha: prSha(8097) }]
        : [],
    );
  if (path === `${OPS}/commits/${prSha(8097)}/pulls`) return json(res, 200, [MERGED_PR]);
  const onePull = new RegExp(`^${OPS}/pulls/(\\d+)$`).exec(path);
  if (onePull) {
    const n = Number(onePull[1]);
    const pr = prByNumber.get(n);
    if (pr) return json(res, 200, pullJson(pr));
    return n === MERGED_PR.number
      ? json(res, 200, MERGED_PR)
      : json(res, 404, { message: "Not Found" });
  }
  const prFiles = new RegExp(`^${OPS}/pulls/(\\d+)/files$`).exec(path);
  if (prFiles) {
    const n = Number(prFiles[1]);
    const pr = prByNumber.get(n);
    const st = prState.get(n);
    if (n === MERGED_PR.number)
      return json(res, 200, [
        { filename: "posts/2030/2030-01-09-fixture-next.json", status: "added", sha: prSha(8099) },
      ]);
    return pr && st
      ? json(res, 200, [{ filename: pr.path, status: "added", sha: blobSha(st.body) }])
      : json(res, 200, [{ filename: "README.md", status: "modified", sha: prSha(8098) }]);
  }
  if (path.startsWith(`${OPS}/contents/`)) {
    const ref = url.searchParams.get("ref") ?? "";
    const pr = openPrs.find((p) => prState.get(p.number)?.head === ref);
    if (pr && path === `${OPS}/contents/${pr.path}`) {
      res.writeHead(200, { "content-type": "application/vnd.github.raw+json" });
      return res.end(prState.get(pr.number)?.body);
    }
    return json(res, 404, { message: "Not Found" });
  }
  const prStatuses = new RegExp(`^${OPS}/commits/([0-9a-f]{40})/statuses$`).exec(path);
  if (prStatuses) {
    const pr = prOfHead(prStatuses[1] ?? "");
    const st = pr && prState.get(pr.number);
    return json(
      res,
      200,
      pr && st ? [{ context: "posts/check", state: st.check, created_at: hoursAgo(4) }] : [],
    );
  }
  const prComments = new RegExp(`^${OPS}/issues/(\\d+)/comments$`).exec(path);
  if (prComments) {
    const pr = prByNumber.get(Number(prComments[1]));
    // The approval names the first head SHA: after a write it is an earlier approval (RDS-53).
    return json(
      res,
      200,
      pr?.approved
        ? [
            {
              body: `${REVIEW_MARKER}\nReviewed ${prSha(pr.number)}`,
              user: { login: "vbenedito" },
              created_at: hoursAgo(3),
            },
          ]
        : [],
    );
  }
  if (path === `${PUBLIC}/issues`) return json(res, 200, issues);
  if (path === `${PUBLIC}/pulls`) return json(res, 200, pulls);
  const runs = /^\/repos\/vbenedito\/careeros(-ops)?\/actions\/workflows\/([a-z.-]+)\/runs$/.exec(
    path,
  );
  if (runs) {
    const entry = (runs[1] ? OPS_WORKFLOW_RUNS : WORKFLOW_RUNS)[runs[2] ?? ""];
    if (!entry) return json(res, 404, { message: "Not Found" });
    const run =
      url.searchParams.get("status") === "success" ? (entry.success ?? entry.latest) : entry.latest;
    return json(res, 200, { total_count: run ? 1 : 0, workflow_runs: run ? [run] : [] });
  }
  if (path === `${PUBLIC}/commits/${HEAD}/check-runs`) return json(res, 200, checkRuns);
  return json(res, 404, { message: "Not Found" });
}).listen(port, "127.0.0.1");
