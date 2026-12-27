import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { LEETCODE_USER_AGENT_VERSION, readPublicProfile } from "./client";
import { fakeFetch, profileReply, recentReply, reply, USERNAME } from "./fixtures";

const URL_ = "http://127.0.0.1:1/graphql/";
const read = (fetcher: typeof fetch) =>
  readPublicProfile(USERNAME, { fetcher, url: URL_, siteUrl: "https://careeros.example" });

afterEach(() => vi.useRealTimers());

describe("LeetCode client", () => {
  it("DGN-07 two anonymous POSTs, the username only as a variable, only the allowed fields", async () => {
    const { fetcher, calls } = fakeFetch(reply(profileReply), reply(recentReply));
    const result = await read(fetcher);
    expect(result.kind).toBe("ok");
    expect(calls).toHaveLength(2);
    for (const { url, init } of calls) {
      expect(url).toBe(URL_);
      expect(init).toMatchObject({ method: "POST", redirect: "manual", credentials: "omit" });
      expect(init.headers).toEqual({
        "content-type": "application/json",
        "user-agent": `CareerOS/${LEETCODE_USER_AGENT_VERSION} (+https://careeros.example)`,
      });
      const body = JSON.parse(String(init.body));
      expect(body.variables.username).toBe(USERNAME);
      expect(body.query).not.toContain(USERNAME);
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
    const [first, second] = calls.map((c) => JSON.parse(String(c.init.body)));
    const words = (query: string) => query.match(/[A-Za-z]+/g);
    expect(words(first.query)).toEqual(
      [
        "query profile username String matchedUser username username",
        "submitStatsGlobal acSubmissionNum difficulty count",
        "tagProblemCounts advanced tagSlug problemsSolved",
        "intermediate tagSlug problemsSolved fundamental tagSlug problemsSolved",
      ]
        .join(" ")
        .split(" "),
    );
    expect(words(second.query)).toEqual(
      "query recent username String limit Int recentAcSubmissionList username username limit limit titleSlug timestamp".split(
        " ",
      ),
    );
    expect(second.variables).toEqual({ username: USERNAME, limit: 20 });
  });

  it("DGN-08 403, 429, a redirect or a body that is not JSON is blocked: one call, no retry", async () => {
    for (const answer of [
      reply(profileReply, 403),
      reply(profileReply, 429),
      reply("", 302, { location: "https://elsewhere.example/" }),
      // A redirect is a block whatever its body is.
      reply(profileReply, 302, { location: "https://elsewhere.example/" }),
      reply("<html>Just a moment...</html>"),
      reply("<html>bad gateway</html>", 502),
      reply("", 500),
      reply(`<html>${"x".repeat(400_000)}`),
    ]) {
      const { fetcher, calls } = fakeFetch(answer);
      expect(await read(fetcher)).toMatchObject({ kind: "blocked", status: answer.status });
      expect(calls).toHaveLength(1);
    }
  });

  it("DGN-08 a block on the second call is blocked too", async () => {
    const { fetcher } = fakeFetch(reply(profileReply), reply("nope", 429));
    expect(await read(fetcher)).toMatchObject({ kind: "blocked", status: 429 });
  });

  it("DGN-09 errors, wrong shape, a JSON error status or a huge JSON body fail closed", async () => {
    for (const answer of [
      reply({ errors: [{ message: USERNAME }] }),
      reply({ ...profileReply, errors: [{ message: "x" }] }),
      reply({ data: {} }),
      reply(null),
      reply(profileReply, 500),
      reply(`{"data":"${"x".repeat(400_000)}"}`),
    ]) {
      const { fetcher, calls } = fakeFetch(answer);
      expect((await read(fetcher)).kind).toBe("failed");
      expect(calls).toHaveLength(1);
    }
    const second = fakeFetch(reply(profileReply), reply({ errors: [{ message: "x" }] }));
    expect((await read(second.fetcher)).kind).toBe("failed");
  });

  it("DGN-08 DGN-09 the body is read up to 256 KiB, then dropped", async () => {
    const CHUNK = 16 * 1024;
    for (const [start, kind] of [
      ["{", "failed"],
      ["<", "blocked"],
    ] as const) {
      let pulled = 0;
      let cancelled = false;
      // Stands for an endless body. It ends at 8 MiB so that a missing cap fails, not hangs.
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (pulled >= 512 * CHUNK) return controller.close();
          const chunk = new Uint8Array(CHUNK).fill("x".charCodeAt(0));
          if (pulled === 0) chunk[0] = start.charCodeAt(0);
          pulled += CHUNK;
          controller.enqueue(chunk);
        },
        cancel() {
          cancelled = true;
        },
      });
      const { fetcher } = fakeFetch(new Response(body));
      expect((await read(fetcher)).kind).toBe(kind);
      expect(pulled).toBeGreaterThan(256 * 1024);
      expect(pulled).toBeLessThanOrEqual(256 * 1024 + 4 * CHUNK);
      expect(cancelled).toBe(true);
    }
  });

  it("DGN-11 matchedUser null is not found, also next to errors; the list is not asked for", async () => {
    for (const body of [
      { data: { matchedUser: null } },
      { errors: [{ message: "That user does not exist." }], data: { matchedUser: null } },
    ]) {
      const { fetcher, calls } = fakeFetch(reply(body));
      expect((await read(fetcher)).kind).toBe("not_found");
      expect(calls).toHaveLength(1);
    }
  });

  it("DGN-07 a network error fails without a retry", async () => {
    const { fetcher, calls } = fakeFetch(new TypeError(`fetch failed for ${USERNAME}`));
    expect(await read(fetcher)).toEqual({ kind: "failed", code: "network_error", status: null });
    expect(calls).toHaveLength(1);
  });

  it("DGN-07 each call gives up after 5 s, also while reading the body", async () => {
    const hanging = () => new Promise<Response>(() => {});
    const stalledBody = () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode('{"data":'));
            },
          }),
        ),
      );
    for (const answer of [hanging, stalledBody]) {
      vi.useFakeTimers();
      const { fetcher } = fakeFetch(answer);
      let done: unknown;
      const pending = read(fetcher).then((r) => {
        done = r;
      });
      await vi.advanceTimersByTimeAsync(4999);
      expect(done).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(done).toMatchObject({ kind: "failed", code: "timeout" });
      vi.useRealTimers();
    }
  });
});
