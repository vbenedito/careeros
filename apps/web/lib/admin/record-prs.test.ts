import { REVIEW_MARKER } from "@careeros/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  isApproved,
  latestCheckState,
  loadRecordPrs,
  MAX_RECORD_PRS,
  OPS_OWNER,
} from "./record-prs";

const TOKEN = "test-token-not-real";
const SHA = (n: number) => String(n).padStart(40, "0");
const entry = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  caption: "c",
  hashtags: ["#x"],
  link: null,
  alt_text: null,
  text_version: "t",
  ...extra,
});
const record = (date: string, slug: string) =>
  JSON.stringify({
    schema: 1,
    slug,
    date,
    time: "19:00",
    timezone: "America/Sao_Paulo",
    pillar: "your-real-week",
    format: "chart",
    video: {
      release: `post-${date}-${slug}`,
      asset: `${date}-${slug}.mp4`,
      sha256: "a".repeat(64),
    },
    music_license: "original:careeros_music:1",
    ai_label: false,
    platforms: { instagram: entry("ready"), youtube: entry("ready", { title: "T" }) },
  });

const PATH = "posts/2030/2030-02-01-fixture-one.json";
const pull = (n: number, over: Record<string, unknown> = {}) => ({
  number: n,
  title: "post: fixture",
  html_url: `https://github.com/vbenedito/careeros-ops/pull/${n}`,
  created_at: "2030-01-30T12:00:00Z",
  labels: [],
  head: { sha: SHA(n) },
  ...over,
});

type Routes = Record<string, () => Response>;
const json =
  (body: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(body), { status });

const BLOB = "c".repeat(40);

/** A fetcher over a route table keyed by the URL without the host. */
function fakeFetch(routes: Routes) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    const key = url.replace("https://api.github.com/repos/vbenedito/careeros-ops/", "");
    const route = routes[key];
    return route ? route() : new Response("{}", { status: 404 });
  };
  return { fetcher: fetcher as never, calls };
}

const okRoutes = (n: number, over: Routes = {}): Routes => ({
  [`pulls/${n}/files?per_page=100`]: json([{ filename: PATH, status: "added", sha: BLOB }]),
  [`contents/${PATH}?ref=${SHA(n)}`]: () => new Response(record("2030-02-01", "fixture-one")),
  [`commits/${SHA(n)}/statuses?per_page=100`]: json([
    { context: "posts/check", state: "success", created_at: "2030-01-30T12:05:00Z" },
  ]),
  [`issues/${n}/comments?per_page=100`]: json([
    {
      body: `${REVIEW_MARKER}\nReviewed ${SHA(n)}`,
      user: { login: "vbenedito" },
      created_at: "2030-01-30T13:00:00Z",
    },
  ]),
  ...over,
});

describe("RDS-41 open record PRs", () => {
  it("RDS-41 reads title, one file, the record at the head, the check and the approval", async () => {
    const { fetcher, calls } = fakeFetch({
      "pulls?state=open&per_page=100": json([
        pull(1, { labels: [{ name: "hold" }] }),
        pull(2, { title: "chore: other" }),
      ]),
      ...okRoutes(1),
    });
    const load = await loadRecordPrs({ token: TOKEN, fetcher });
    expect(load).toMatchObject({ status: "ok", invalid: [] });
    if (load.status !== "ok") return;
    expect(load.prs).toHaveLength(1);
    expect(load.prs[0]).toMatchObject({
      number: 1,
      stem: "2030-02-01-fixture-one",
      path: PATH,
      headSha: SHA(1),
      openedAt: "2030-01-30T12:00:00Z",
      held: true,
      check: "success",
      approved: true,
    });
    // The other PR is not a post: no file request for it. The token is only in the header.
    expect(calls.some((c) => c.url.includes("/pulls/2/"))).toBe(false);
    expect(calls.every((c) => c.headers.Authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(calls.every((c) => !c.url.includes(TOKEN))).toBe(true);
    expect(JSON.stringify(load)).not.toContain(TOKEN);
  });

  it("RDS-41 a PR that changes two files, or a path outside posts/, is skipped without a mention", async () => {
    const { fetcher } = fakeFetch({
      "pulls?state=open&per_page=100": json([pull(1), pull(2)]),
      "pulls/1/files?per_page=100": json([
        { filename: PATH, status: "added", sha: BLOB },
        { filename: "README.md", status: "modified", sha: BLOB },
      ]),
      "pulls/2/files?per_page=100": json([{ filename: "docs/x.json", status: "added", sha: BLOB }]),
    });
    expect(await loadRecordPrs({ token: TOKEN, fetcher })).toEqual({
      status: "ok",
      prs: [],
      invalid: [],
    });
  });

  it("RDS-41 an invalid record is named by PR and path; a PR read that fails is named with its HTTP status only", async () => {
    const { fetcher } = fakeFetch({
      "pulls?state=open&per_page=100": json([pull(1), pull(2)]),
      ...okRoutes(1, { [`contents/${PATH}?ref=${SHA(1)}`]: () => new Response("{ nope") }),
      ...okRoutes(2, { [`commits/${SHA(2)}/statuses?per_page=100`]: json({}, 502) }),
    });
    const load = await loadRecordPrs({ token: TOKEN, fetcher });
    expect(load).toEqual({
      status: "ok",
      prs: [],
      invalid: [`PR #1 ${PATH}`, "PR #2 (HTTP 502)"],
    });
  });

  it("RDS-41 ADM-16 reads at most MAX_RECORD_PRS record PRs, newest first, and names the rest", async () => {
    const numbers = Array.from({ length: MAX_RECORD_PRS + 2 }, (_, i) => i + 1);
    const { fetcher, calls } = fakeFetch({
      "pulls?state=open&per_page=100": json(numbers.map((n) => pull(n))),
      ...Object.assign({}, ...numbers.map((n) => okRoutes(n))),
    });
    const load = await loadRecordPrs({ token: TOKEN, fetcher });
    if (load.status !== "ok") throw new Error("expected ok");
    expect(load.prs.map((p) => p.number)).toEqual(numbers.slice(2).reverse());
    expect(load.invalid).toEqual([
      `PR #1 (not read: more than ${MAX_RECORD_PRS} open record PRs)`,
      `PR #2 (not read: more than ${MAX_RECORD_PRS} open record PRs)`,
    ]);
    expect(calls.some((c) => /\/pulls\/[12]\/files/.test(c.url))).toBe(false);
  });

  it("RDS-41 a record whose stem differs from its date and slug is invalid", async () => {
    const { fetcher } = fakeFetch({
      "pulls?state=open&per_page=100": json([pull(1)]),
      ...okRoutes(1, {
        [`contents/${PATH}?ref=${SHA(1)}`]: () => new Response(record("2030-02-01", "other-slug")),
      }),
    });
    expect(await loadRecordPrs({ token: TOKEN, fetcher })).toMatchObject({
      invalid: [`PR #1 ${PATH}`],
    });
  });

  it("RDS-41 ADM-08 listing failure or no token: unavailable with the HTTP status only", async () => {
    const down = fakeFetch({ "pulls?state=open&per_page=100": json({}, 403) });
    expect(await loadRecordPrs({ token: TOKEN, fetcher: down.fetcher })).toEqual({
      status: "unavailable",
      httpStatus: 403,
    });
    expect(await loadRecordPrs({ token: null })).toEqual({
      status: "unavailable",
      httpStatus: null,
    });
    const bad = fakeFetch({ "pulls?state=open&per_page=100": json({ no: "list" }) });
    expect(await loadRecordPrs({ token: TOKEN, fetcher: bad.fetcher })).toMatchObject({
      status: "unavailable",
      reason: "unreadable",
    });
  });
});

describe("RDS-41 check and approval rules (PST-37, T13)", () => {
  const at = (iso: string) => Date.parse(iso);
  const approval = (login: string, createdAt: string, sha = SHA(1), first = REVIEW_MARKER) => ({
    body: `${first}\nReviewed ${sha}`,
    created_at: createdAt,
    user: { login },
  });
  const ok = { state: "success", at: at("2030-01-30T12:05:00Z") } as const;

  it("RDS-41 the newest posts/check status decides; none is missing", () => {
    expect(latestCheckState([])).toEqual({ state: "missing", at: null });
    const newest = latestCheckState([
      { context: "posts/check", state: "pending", created_at: "2030-01-30T12:00:00Z" },
      { context: "posts/check", state: "failure", created_at: "2030-01-30T12:10:00Z" },
      { context: "ci", state: "success", created_at: "2030-01-30T12:20:00Z" },
    ]);
    expect(newest.state).toBe("failure");
  });

  it("RDS-41 approval needs the owner, the marker on the first line, the head SHA and a time after the check", () => {
    const later = "2030-01-30T13:00:00Z";
    expect(isApproved([approval(OPS_OWNER, later)], SHA(1), ok, OPS_OWNER)).toBe(true);
    // Before the check, another author, another SHA, marker not on the first line: no approval.
    expect(isApproved([approval(OPS_OWNER, "2030-01-30T12:00:00Z")], SHA(1), ok, OPS_OWNER)).toBe(
      false,
    );
    expect(isApproved([approval("someone", later)], SHA(1), ok, OPS_OWNER)).toBe(false);
    expect(isApproved([approval(OPS_OWNER, later, SHA(9))], SHA(1), ok, OPS_OWNER)).toBe(false);
    expect(isApproved([approval(OPS_OWNER, later, SHA(1), "hello")], SHA(1), ok, OPS_OWNER)).toBe(
      false,
    );
    // The check did not succeed: never approved.
    expect(
      isApproved([approval(OPS_OWNER, later)], SHA(1), { state: "pending", at: ok.at }, OPS_OWNER),
    ).toBe(false);
  });
});
