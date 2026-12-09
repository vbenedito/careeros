import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  HOLD_DONE_MESSAGE,
  handleWrite,
  isSameOriginWrite,
  logLine,
  NOT_SET_UP_MESSAGE,
  STALE_MESSAGE,
  type WriteDeps,
} from "./post-write";
import type { PostEntry } from "./posts";

const ORIGIN = "https://careeros.example";
const TOKEN = "write_canary_9f2c";
const STEM = "2030-01-08-fixture-edit";
const PATH = `posts/2030/${STEM}.json`;
const HEAD = "a".repeat(40);
const BLOB = "b".repeat(40);
const NOW = new Date("2030-01-05T15:00:00Z");
const BASE = "https://api.github.com/repos/vbenedito/careeros-ops/";

const recordOf = (over: Record<string, unknown> = {}) => ({
  schema: 1,
  slug: "fixture-edit",
  date: "2030-01-08",
  time: "19:00",
  timezone: "America/Sao_Paulo",
  pillar: "your-real-week",
  format: "chart",
  video: { release: `post-${STEM}`, asset: `${STEM}.mp4`, sha256: "c".repeat(64) },
  music_license: "licence-ref-7",
  ai_label: false,
  platforms: {
    instagram: {
      status: "ready",
      caption: "Old caption",
      hashtags: ["#one"],
      link: null,
      alt_text: "Alt",
      text_version: "t1",
    },
    youtube: {
      status: "ready",
      caption: "Old description",
      hashtags: [],
      link: null,
      alt_text: null,
      text_version: "t1",
      title: "Old title",
    },
  },
  ...over,
});

interface Call {
  method: string;
  path: string;
  auth: string | null;
  cache: RequestCache | undefined;
  body: unknown;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const pullOf = (over: Record<string, unknown> = {}) => ({
  number: 41,
  state: "open",
  title: `post: ${STEM}`,
  merged_at: null,
  labels: [],
  head: { sha: HEAD, ref: `post/${STEM}`, repo: { full_name: "vbenedito/careeros-ops" } },
  base: { ref: "main" },
  ...over,
});

/** A fake GitHub over a route table keyed by "METHOD path" (path after the repository). */
function fakeGithub(over: Record<string, () => Response> = {}, record = recordOf()) {
  const calls: Call[] = [];
  const routes: Record<string, () => Response> = {
    "GET pulls/41": () => json(pullOf()),
    "GET pulls/41/files?per_page=100": () => json([{ filename: PATH, status: "added", sha: BLOB }]),
    [`GET contents/${PATH}?ref=${HEAD}`]: () => new Response(JSON.stringify(record, null, 2)),
    [`PUT contents/${PATH}`]: () =>
      json({ content: { sha: "d".repeat(40) }, commit: { sha: "e".repeat(40) } }),
    "POST issues/41/labels": () => json([{ name: "hold" }]),
    ...over,
  };
  const fetcher = async (url: string, init: RequestInit) => {
    const method = init.method ?? "GET";
    const path = url.replace(BASE, "");
    const headers = init.headers as Record<string, string>;
    calls.push({
      method,
      path,
      auth: headers.Authorization ?? null,
      cache: init.cache,
      body: typeof init.body === "string" ? JSON.parse(init.body) : null,
    });
    const route = routes[`${method} ${path}`];
    return route ? route() : json({ message: "Not Found" }, 404);
  };
  return { fetcher, calls };
}

function depsOf(
  gh: ReturnType<typeof fakeGithub>,
  over: Partial<WriteDeps> = {},
): WriteDeps & { lines: string[]; revalidated: number } {
  const lines: string[] = [];
  const out = {
    isAdmin: async () => true,
    token: () => TOKEN,
    siteOrigin: () => ORIGIN,
    fetcher: gh.fetcher,
    now: () => NOW,
    mainPosts: async () => [] as PostEntry[],
    log: (line: string) => lines.push(line),
    revalidated: 0,
    revalidate: () => {
      out.revalidated += 1;
    },
    lines,
    ...over,
  };
  return out;
}

const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/admin/posts/${STEM}/save`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      "sec-fetch-site": "same-origin",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const saveBody = (platforms: unknown = { instagram: { caption: "New caption" } }) => ({
  pr: 41,
  headSha: HEAD,
  blobSha: BLOB,
  platforms,
});

const writes = (calls: Call[]) => calls.filter((c) => c.method !== "GET");

describe("RDS-52 Save changes", () => {
  it("RDS-52 a valid save commits one file to the PR head branch and nothing else", async () => {
    const gh = fakeGithub();
    const deps = depsOf(gh);
    const res = await handleWrite("save", request(saveBody()), STEM, deps);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      ok: true,
      message: "Saved. The checks and a new marketing review run before the merge at 17:00.",
      headSha: "e".repeat(40),
      blobSha: "d".repeat(40),
    });
    const put = writes(gh.calls);
    expect(put.map((c) => `${c.method} ${c.path}`)).toEqual([`PUT contents/${PATH}`]);
    const sent = put[0]?.body as { message: string; content: string; sha: string; branch: string };
    expect(sent.message).toBe(`post: edit ${STEM} from admin`);
    expect(sent.sha).toBe(BLOB);
    expect(sent.branch).toBe(`post/${STEM}`);
    const written = JSON.parse(Buffer.from(sent.content, "base64").toString("utf8"));
    expect(written).toEqual(
      recordOf({
        platforms: {
          ...recordOf().platforms,
          instagram: { ...recordOf().platforms.instagram, caption: "New caption" },
        },
      }),
    );
    // The key order of the file is kept.
    expect(Object.keys(written)).toEqual(Object.keys(recordOf()));
    expect(deps.revalidated).toBe(1);
  });

  it("RDS-52 RDS-51 every GitHub call uses the write token, without cache; RDS-56 at most 6", async () => {
    const gh = fakeGithub();
    await handleWrite("save", request(saveBody()), STEM, depsOf(gh));
    expect(gh.calls.length).toBeLessThanOrEqual(6);
    for (const c of gh.calls) {
      expect(c.auth).toBe(`Bearer ${TOKEN}`);
      expect(c.cache).toBe("no-store");
    }
  });

  it("RDS-52 on/off switches ready and skipped, a draft stays, alt text and title are edited", async () => {
    const record = recordOf({
      platforms: {
        ...recordOf().platforms,
        tiktok: {
          status: "draft",
          caption: "",
          hashtags: [],
          link: null,
          alt_text: null,
          text_version: "t1",
        },
      },
    });
    const gh = fakeGithub({}, record);
    const res = await handleWrite(
      "save",
      request(
        saveBody({
          instagram: { on: false, alt_text: "  " },
          youtube: { title: "New title", hashtags: ["#two"] },
          tiktok: { on: true },
        }),
      ),
      STEM,
      depsOf(gh),
    );
    expect(res.status).toBe(200);
    const sent = writes(gh.calls)[0]?.body as { content: string };
    const written = JSON.parse(Buffer.from(sent.content, "base64").toString("utf8"));
    expect(written.platforms.instagram).toMatchObject({ status: "skipped", alt_text: null });
    expect(written.platforms.youtube).toMatchObject({ title: "New title", hashtags: ["#two"] });
    expect(written.platforms.tiktok.status).toBe("draft");
  });

  it("RDS-52 a stale head SHA answers 409 and writes nothing", async () => {
    const gh = fakeGithub({
      "GET pulls/41": () => json(pullOf({ head: { ...pullOf().head, sha: "f".repeat(40) } })),
    });
    const res = await handleWrite("save", request(saveBody()), STEM, depsOf(gh));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "STALE", message: STALE_MESSAGE });
    expect(writes(gh.calls)).toEqual([]);
  });

  it("RDS-52 a stale blob SHA, or GitHub refusing the write, answers 409", async () => {
    const blob = fakeGithub({
      "GET pulls/41/files?per_page=100": () =>
        json([{ filename: PATH, status: "added", sha: "9".repeat(40) }]),
    });
    expect((await handleWrite("save", request(saveBody()), STEM, depsOf(blob))).status).toBe(409);
    expect(writes(blob.calls)).toEqual([]);
    const race = fakeGithub({ [`PUT contents/${PATH}`]: () => json({ message: "sha" }, 409) });
    const res = await handleWrite("save", request(saveBody()), STEM, depsOf(race));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ message: STALE_MESSAGE });
  });

  it("RDS-50 RDS-52 a merged PR, a held PR or a closed edit window answer 409 and write nothing", async () => {
    for (const [over, now] of [
      [
        {
          "GET pulls/41": () =>
            json(pullOf({ state: "closed", merged_at: "2030-01-08T20:00:00Z" })),
        },
        NOW,
      ],
      [{ "GET pulls/41": () => json(pullOf({ labels: [{ name: "hold" }] })) }, NOW],
      [{}, new Date("2030-01-08T20:00:00Z")],
    ] as const) {
      const gh = fakeGithub(over);
      const res = await handleWrite(
        "save",
        request(saveBody()),
        STEM,
        depsOf(gh, { now: () => now }),
      );
      expect(res.status).toBe(409);
      expect(writes(gh.calls)).toEqual([]);
    }
  });

  it("RDS-52 an invalid caption answers 422 with the failure names and writes nothing", async () => {
    const gh = fakeGithub();
    const res = await handleWrite(
      "save",
      request(saveBody({ instagram: { caption: "   " } })),
      STEM,
      depsOf(gh),
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      error: "INVALID",
      failures: ["empty-field (instagram)"],
    });
    expect(writes(gh.calls)).toEqual([]);
    // A hashtag without # fails the record schema.
    const bad = await handleWrite(
      "save",
      request(saveBody({ instagram: { hashtags: ["nohash"] } })),
      STEM,
      depsOf(fakeGithub()),
    );
    expect(bad.status).toBe(422);
  });

  it("RDS-50 a network the post does not have, or a field that is not editable, is refused", async () => {
    const gh = fakeGithub();
    const missing = await handleWrite(
      "save",
      request(saveBody({ linkedin: { caption: "x" } })),
      STEM,
      depsOf(gh),
    );
    expect(missing.status).toBe(422);
    for (const platforms of [
      { instagram: { link: "https://x" } },
      { instagram: { title: "x" } },
      { youtube: { alt_text: "x" } },
      { instagram: { text_version: "x" } },
    ]) {
      const res = await handleWrite("save", request(saveBody(platforms)), STEM, depsOf(gh));
      expect(res.status, JSON.stringify(platforms)).toBe(400);
    }
    const date = await handleWrite(
      "save",
      request({ ...saveBody(), date: "2030-01-09" }),
      STEM,
      depsOf(gh),
    );
    expect(date.status).toBe(400);
    expect(writes(gh.calls)).toEqual([]);
  });

  it("RDS-52 no change writes nothing", async () => {
    const gh = fakeGithub();
    const res = await handleWrite(
      "save",
      request(saveBody({ instagram: { caption: "Old caption" } })),
      STEM,
      depsOf(gh),
    );
    expect(await res.json()).toMatchObject({ ok: true, unchanged: true });
    expect(writes(gh.calls)).toEqual([]);
  });
});

describe("RDS-52 guard, origin and body", () => {
  it("ADM-02 RDS-52 a non-admin gets the plain 404 and GitHub is not called", async () => {
    const gh = fakeGithub();
    for (const action of ["save", "hold"] as const) {
      const res = await handleWrite(
        action,
        request(saveBody()),
        STEM,
        depsOf(gh, { isAdmin: async () => false }),
      );
      expect(res.status).toBe(404);
      expect(await res.text()).toBe("Not Found");
    }
    const thrown = await handleWrite(
      "save",
      request(saveBody()),
      STEM,
      depsOf(gh, {
        isAdmin: async () => {
          throw new Error("auth down");
        },
      }),
    );
    expect(thrown.status).toBe(404);
    expect(gh.calls).toEqual([]);
  });

  it("SEC-08 RDS-52 a wrong origin or a cross-site fetch is refused with 403", async () => {
    const gh = fakeGithub();
    for (const headers of [
      { origin: "https://evil.example" },
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
    ]) {
      const res = await handleWrite("save", request(saveBody(), headers), STEM, depsOf(gh));
      expect(res.status, JSON.stringify(headers)).toBe(403);
    }
    const noOrigin = new Request(`${ORIGIN}/admin/posts/${STEM}/save`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(saveBody()),
    });
    expect(isSameOriginWrite(noOrigin, ORIGIN)).toBe(false);
    expect(gh.calls).toEqual([]);
  });

  it("RDS-51 without the write token both actions answer 'Editing is not set up'", async () => {
    for (const action of ["save", "hold"] as const) {
      const gh = fakeGithub();
      const res = await handleWrite(
        action,
        request(saveBody()),
        STEM,
        depsOf(gh, { token: () => null }),
      );
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ message: NOT_SET_UP_MESSAGE });
      expect(gh.calls).toEqual([]);
    }
  });

  it("RDS-52 JSON only, at most 64 KB, a well-formed stem", async () => {
    const gh = fakeGithub();
    expect(
      (
        await handleWrite(
          "save",
          request("pr=41", { "content-type": "text/plain" }),
          STEM,
          depsOf(gh),
        )
      ).status,
    ).toBe(415);
    const big = { ...saveBody({ instagram: { caption: "x".repeat(70_000) } }) };
    expect((await handleWrite("save", request(big), STEM, depsOf(gh))).status).toBe(413);
    expect((await handleWrite("save", request("{nope"), STEM, depsOf(gh))).status).toBe(400);
    expect((await handleWrite("save", request(saveBody()), "../main", depsOf(gh))).status).toBe(
      404,
    );
    expect(gh.calls).toEqual([]);
  });

  it("RDS-55 one log line per request: action, stem, PR, result, commit; never token, body or caption", async () => {
    const gh = fakeGithub();
    const deps = depsOf(gh);
    await handleWrite(
      "save",
      request(saveBody({ instagram: { caption: "Secret words" } })),
      STEM,
      deps,
    );
    await handleWrite("save", request(saveBody(), { origin: "https://evil.example" }), STEM, deps);
    expect(deps.lines).toHaveLength(2);
    expect(JSON.parse(deps.lines[0] ?? "")).toEqual({
      level: "info",
      event: "admin.post.write",
      action: "save",
      stem: STEM,
      pr: 41,
      result: "ok",
      commit: "e".repeat(40),
    });
    expect(JSON.parse(deps.lines[1] ?? "")).toMatchObject({ result: 403, pr: null });
    for (const line of deps.lines) {
      expect(line).not.toContain(TOKEN);
      expect(line).not.toContain("Secret words");
      expect(line).not.toContain("Old caption");
    }
    expect(
      JSON.parse(logLine("hold", "<script>", { status: 404, pr: null, commit: null })).stem,
    ).toBeNull();
  });
});

describe("RDS-54 Stop this post", () => {
  const holdReq = (body: unknown) =>
    new Request(`${ORIGIN}/admin/posts/${STEM}/hold`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify(body),
    });

  it("RDS-54 an open PR gets one label, hold; RDS-56 at most 3 requests", async () => {
    const gh = fakeGithub();
    const deps = depsOf(gh);
    const res = await handleWrite("hold", holdReq({ pr: 41, headSha: HEAD }), STEM, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, message: HOLD_DONE_MESSAGE });
    expect(writes(gh.calls).map((c) => [`${c.method} ${c.path}`, c.body])).toEqual([
      ["POST issues/41/labels", { labels: ["hold"] }],
    ]);
    expect(gh.calls.length).toBeLessThanOrEqual(3);
    expect(deps.revalidated).toBe(1);
  });

  it("RDS-54 a stale head answers 409; a PR that already has hold writes nothing", async () => {
    const stale = fakeGithub();
    expect(
      (await handleWrite("hold", holdReq({ pr: 41, headSha: "f".repeat(40) }), STEM, depsOf(stale)))
        .status,
    ).toBe(409);
    expect(writes(stale.calls)).toEqual([]);
    const held = fakeGithub({ "GET pulls/41": () => json(pullOf({ labels: [{ name: "hold" }] })) });
    const res = await handleWrite("hold", holdReq({ pr: 41, headSha: HEAD }), STEM, depsOf(held));
    expect(res.status).toBe(200);
    expect(writes(held.calls)).toEqual([]);
  });

  it("RDS-54 T14 a merged post: the PR of the record's last commit on main is labelled", async () => {
    const MERGE = "9".repeat(40);
    const gh = fakeGithub({
      [`GET commits?path=${encodeURIComponent(PATH)}&sha=main&per_page=1`]: () =>
        json([{ sha: MERGE }]),
      [`GET commits/${MERGE}/pulls`]: () =>
        json([
          pullOf({ number: 44, state: "open" }),
          pullOf({ state: "closed", merged_at: "2030-01-08T20:00:00Z", merge_commit_sha: MERGE }),
        ]),
    });
    const res = await handleWrite("hold", holdReq({ pr: null, headSha: null }), STEM, depsOf(gh));
    expect(res.status).toBe(200);
    expect(writes(gh.calls).map((c) => c.path)).toEqual(["issues/41/labels"]);
    expect(gh.calls.length).toBeLessThanOrEqual(3);
  });

  it("RDS-52 never main: a PR from main, or into another branch, is refused", async () => {
    for (const over of [
      { head: { ...pullOf().head, ref: "main" } },
      { base: { ref: "release" } },
    ]) {
      const gh = fakeGithub({ "GET pulls/41": () => json(pullOf(over)) });
      expect((await handleWrite("save", request(saveBody()), STEM, depsOf(gh))).status).toBe(409);
      expect(writes(gh.calls)).toEqual([]);
    }
  });

  it("RDS-52 a GitHub 422 on the write is a GitHub error, not a stale post", async () => {
    const gh = fakeGithub({ [`PUT contents/${PATH}`]: () => json({ message: "invalid" }, 422) });
    const res = await handleWrite("save", request(saveBody()), STEM, depsOf(gh));
    expect(res.status).toBe(502);
  });

  it("RDS-54 a post out on every network cannot be stopped; no merged PR found answers 409", async () => {
    const out: PostEntry = {
      stem: STEM,
      record: recordOf() as never,
      state: {
        schema: 1,
        platforms: {
          instagram: {
            status: "published",
            attempts: 1,
            platform_id: "1",
            url: null,
            published_at: "2030-01-08T22:00:00.000Z",
            issue: null,
            error: null,
            metrics: null,
          },
          youtube: {
            status: "skipped",
            attempts: 0,
            platform_id: null,
            url: null,
            published_at: null,
            issue: null,
            error: null,
            metrics: null,
          },
        },
      },
      stateInvalid: false,
    };
    const gh = fakeGithub();
    const res = await handleWrite(
      "hold",
      holdReq({ pr: 41, headSha: HEAD }),
      STEM,
      depsOf(gh, { mainPosts: async () => [out] }),
    );
    expect(res.status).toBe(409);
    expect(writes(gh.calls)).toEqual([]);
    const none = fakeGithub({
      [`GET commits?path=${encodeURIComponent(PATH)}&sha=main&per_page=1`]: () => json([]),
    });
    expect(
      (await handleWrite("hold", holdReq({ pr: null, headSha: null }), STEM, depsOf(none))).status,
    ).toBe(409);
    expect(writes(none.calls)).toEqual([]);
  });

  it("RDS-54 a PR that holds another file is refused", async () => {
    const gh = fakeGithub({
      "GET pulls/41/files?per_page=100": () =>
        json([{ filename: "posts/2030/2030-01-09-other-post.json", status: "added", sha: BLOB }]),
    });
    expect(
      (await handleWrite("hold", holdReq({ pr: 41, headSha: HEAD }), STEM, depsOf(gh))).status,
    ).toBe(409);
    expect(writes(gh.calls)).toEqual([]);
  });
});
