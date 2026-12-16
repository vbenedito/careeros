import { describe, expect, it } from "vitest";
import { ApiError, type FetchLike } from "./mask.ts";
import {
  GhSecretWriter,
  type RunWithStdin,
  SecretWriteError,
  type SecretWriter,
} from "./secrets.ts";
import {
  planChunks,
  TIKTOK_CHUNK_MAX,
  TiktokClient,
  tiktokOutcome,
  tiktokTitle,
  tiktokUrl,
} from "./tiktok.ts";

interface Call {
  url: string;
  init: RequestInit;
}
function stub(...answers: (Response | Error)[]): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init = {}) => {
    calls.push({ url, init });
    const next = answers.shift();
    if (!next) throw new Error("no answer queued");
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetch, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const header = (call: Call | undefined, name: string): string | undefined =>
  (call?.init.headers as Record<string, string> | undefined)?.[name];

const ACCESS = "TT-ACCESS-AAA";
const OLD = "TT-REFRESH-OLD";
const NEW = "TT-REFRESH-NEW";

class MemorySecrets implements SecretWriter {
  writes: { name: string; value: string }[] = [];
  /** How many following writes fail. */
  failures = 0;
  async write(name: string, value: string): Promise<void> {
    if (this.failures > 0) {
      this.failures--;
      throw new Error("write failed");
    }
    this.writes.push({ name, value });
  }
}

function make(...answers: (Response | Error)[]) {
  const s = stub(...answers);
  const secrets = new MemorySecrets();
  const masked: string[] = [];
  const slept: number[] = [];
  const client = new TiktokClient({
    fetch: s.fetch,
    clientKey: "CLIENT-KEY",
    clientSecret: "CLIENT-SECRET-XYZ",
    refreshToken: OLD,
    secrets,
    mask: (v) => {
      masked.push(v);
      return v;
    },
    sleep: async (ms) => {
      slept.push(ms);
    },
  });
  return { ...s, client, secrets, masked, slept };
}
const tokenAnswer = (refresh: string, extra: Record<string, unknown> = {}) =>
  json({
    access_token: ACCESS,
    refresh_token: refresh,
    expires_in: 86400,
    refresh_expires_in: 31536000,
    scope: "user.info.basic,video.publish",
    ...extra,
  });
const ok = (data: unknown) => json({ data, error: { code: "ok", message: "", log_id: "x" } });

describe("PST-16 chunk plan and pure helpers", () => {
  it("PST-16 a file up to 64 MB is a single chunk", () => {
    expect(planChunks(8)).toEqual({
      chunkSize: 8,
      totalChunkCount: 1,
      ranges: [{ start: 0, end: 7 }],
    });
    const sixty = planChunks(60_000_000);
    expect(sixty.totalChunkCount).toBe(1);
    expect(sixty.ranges).toEqual([{ start: 0, end: 59_999_999 }]);
  });
  it("PST-16 a larger file has equal 64 MB chunks and a last chunk that takes the remainder (up to 128 MB)", () => {
    const one = planChunks(100_000_000);
    expect(one).toMatchObject({ chunkSize: TIKTOK_CHUNK_MAX, totalChunkCount: 1 });
    const three = planChunks(200_000_000);
    expect(three.totalChunkCount).toBe(3);
    expect(three.ranges).toEqual([
      { start: 0, end: 63_999_999 },
      { start: 64_000_000, end: 127_999_999 },
      { start: 128_000_000, end: 199_999_999 },
    ]);
    const last = three.ranges[2];
    expect((last?.end ?? 0) - (last?.start ?? 0) + 1).toBeLessThanOrEqual(128_000_000);
    expect(() => planChunks(0)).toThrow(RangeError);
  });
  it("PST-16 the title is the caption and its hashtags", () => {
    expect(tiktokTitle({ caption: "Hello", hashtags: ["#a", "#b"] })).toBe("Hello #a #b");
    expect(tiktokTitle({ caption: "Hello", hashtags: [] })).toBe("Hello");
  });
  it("PST-16 PUBLISH_COMPLETE is published, FAILED is failed with the reason, the rest is pending", () => {
    expect(
      tiktokOutcome({ status: "PUBLISH_COMPLETE", failReason: null, publicPostId: null }),
    ).toEqual({ kind: "published", publicPostId: null });
    expect(
      tiktokOutcome({
        status: "FAILED",
        failReason: "file_format_check_failed",
        publicPostId: null,
      }),
    ).toEqual({ kind: "failed", code: "file_format_check_failed" });
    expect(tiktokOutcome({ status: "FAILED", failReason: null, publicPostId: null })).toEqual({
      kind: "failed",
      code: "failed",
    });
    expect(
      tiktokOutcome({ status: "PROCESSING_UPLOAD", failReason: null, publicPostId: null }).kind,
    ).toBe("pending");
  });
  it("PST-19 the public URL needs a plain username and a numeric post id", () => {
    expect(tiktokUrl("careeros", "7300000000000000000")).toBe(
      "https://www.tiktok.com/@careeros/video/7300000000000000000",
    );
    expect(tiktokUrl(null, "7300")).toBeNull();
    expect(tiktokUrl("bad/name", "7300")).toBeNull();
    expect(tiktokUrl("careeros", "../x")).toBeNull();
  });
});

describe("PST-16 the endpoints", () => {
  it("PST-16 creator info is a POST with the Bearer header and parses the options", async () => {
    const { client, calls } = make(
      ok({
        creator_username: "careeros",
        privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE", 3],
        max_video_post_duration_sec: 300,
      }),
    );
    expect(await client.creatorInfo(ACCESS)).toEqual({
      username: "careeros",
      privacyLevelOptions: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"],
      maxDurationS: 300,
    });
    expect(calls[0]?.url).toBe("https://open.tiktokapis.com/v2/post/publish/creator_info/query/");
    expect(calls[0]?.init.method).toBe("POST");
    expect(header(calls[0], "Authorization")).toBe(`Bearer ${ACCESS}`);
  });

  it("PST-16 init sends a private FILE_UPLOAD post with the chunk plan and no brand flags", async () => {
    const { client, calls } = make(
      ok({ publish_id: "v_pub_9", upload_url: "https://upload.example.test/x?sig=S" }),
    );
    const result = await client.initPost(ACCESS, { title: "Cap #tag", size: 8 });
    expect(result).toEqual({
      publishId: "v_pub_9",
      uploadUrl: "https://upload.example.test/x?sig=S",
    });
    expect(calls[0]?.url).toBe("https://open.tiktokapis.com/v2/post/publish/video/init/");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      post_info: {
        title: "Cap #tag",
        privacy_level: "SELF_ONLY",
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
        brand_content_toggle: false,
        brand_organic_toggle: false,
        is_aigc: false,
      },
      source_info: { source: "FILE_UPLOAD", video_size: 8, chunk_size: 8, total_chunk_count: 1 },
    });
  });

  it("PST-15 #375 init of an AI-generated video sends post_info.is_aigc true", async () => {
    const { client, calls } = make(
      ok({ publish_id: "v_pub_9", upload_url: "https://upload.example.test/x?sig=S" }),
    );
    await client.initPost(ACCESS, { title: "t", size: 8, aiGenerated: true });
    expect(JSON.parse(String(calls[0]?.init.body)).post_info.is_aigc).toBe(true);
  });

  it("PST-16 init reports the API error code (private account) with the HTTP status, never the message", async () => {
    const { client } = make(
      json(
        {
          error: {
            code: "unaudited_client_can_only_post_to_private_accounts",
            message: "SECRET MESSAGE TEXT",
            log_id: "abc",
          },
        },
        403,
      ),
    );
    const error = await client.initPost(ACCESS, { title: "t", size: 8 }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      http_status: 403,
      code: "unaudited_client_can_only_post_to_private_accounts",
    });
    expect(String(error.message)).not.toContain("SECRET MESSAGE TEXT");
  });

  it("PST-16 an error code inside an HTTP 200 answer is a failure too", async () => {
    const { client } = make(json({ data: {}, error: { code: "spam_risk_too_many_posts" } }));
    await expect(client.initPost(ACCESS, { title: "t", size: 8 })).rejects.toMatchObject({
      code: "spam_risk_too_many_posts",
    });
  });

  it("PST-16 an upload URL that is not https is refused", async () => {
    const { client } = make(ok({ publish_id: "p", upload_url: "http://x.test/u" }));
    await expect(client.initPost(ACCESS, { title: "t", size: 8 })).rejects.toMatchObject({
      code: "no_upload_url",
    });
  });

  it("PST-16 a single chunk is one PUT with Content-Range and the whole file", async () => {
    const { client, calls } = make(new Response(null, { status: 201 }));
    await client.upload("https://upload.example.test/u?sig=S", new Uint8Array(8));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init.method).toBe("PUT");
    expect(header(calls[0], "Content-Range")).toBe("bytes 0-7/8");
    expect(header(calls[0], "Content-Length")).toBe("8");
    expect(header(calls[0], "Content-Type")).toBe("video/mp4");
    expect(header(calls[0], "Authorization")).toBeUndefined();
  });

  it("PST-16 a file over 64 MB goes in order, each chunk with its range, the last one longer", async () => {
    const { client, calls } = make(
      new Response(null, { status: 206 }),
      new Response(null, { status: 201 }),
    );
    await client.upload("https://upload.example.test/u", new Uint8Array(130_000_000));
    expect(calls.map((c) => header(c, "Content-Range"))).toEqual([
      "bytes 0-63999999/130000000",
      "bytes 64000000-129999999/130000000",
    ]);
    expect(calls.map((c) => header(c, "Content-Length"))).toEqual(["64000000", "66000000"]);
  });

  it("PST-16 a chunk that gets a 5xx or a network error is sent again; a 4xx stops at once", async () => {
    const retried = make(
      new Response(null, { status: 503 }),
      new Error("network"),
      new Response(null, { status: 201 }),
    );
    await retried.client.upload("https://upload.example.test/u", new Uint8Array(8));
    expect(retried.calls).toHaveLength(3);
    const refused = make(json({ error: { code: "invalid_param" } }, 400));
    await expect(
      refused.client.upload("https://upload.example.test/u", new Uint8Array(8)),
    ).rejects.toMatchObject({ http_status: 400, code: "invalid_param" });
    expect(refused.calls).toHaveLength(1);
  });

  it("PST-16 status fetch reads the status, the reason and the public post id", async () => {
    const { client, calls } = make(
      ok({ status: "PUBLISH_COMPLETE", publicaly_available_post_id: [7300000000000000000] }),
      ok({ status: "FAILED", fail_reason: "file_format_check_failed" }),
    );
    expect(await client.publishStatus(ACCESS, "v_pub_1")).toEqual({
      status: "PUBLISH_COMPLETE",
      failReason: null,
      publicPostId: "7300000000000000000",
    });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ publish_id: "v_pub_1" });
    expect(await client.publishStatus(ACCESS, "v_pub_1")).toMatchObject({
      status: "FAILED",
      failReason: "file_format_check_failed",
    });
  });

  it("PST-19 a 19-digit public post id is read exactly, not rounded as a JSON number", async () => {
    const raw =
      '{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7300000000000000001]},"error":{"code":"ok"}}';
    const { client } = make(new Response(raw, { status: 200 }));
    expect((await client.publishStatus(ACCESS, "v_pub_1")).publicPostId).toBe(
      "7300000000000000001",
    );
  });

  it("PST-16 waiting polls until the status is final, with the poll interval between calls", async () => {
    const { client, calls, slept } = make(
      ok({ status: "PROCESSING_UPLOAD" }),
      ok({ status: "PROCESSING_UPLOAD" }),
      ok({ status: "PUBLISH_COMPLETE" }),
    );
    expect((await client.waitForStatus(ACCESS, "v_pub_1")).status).toBe("PUBLISH_COMPLETE");
    expect(calls).toHaveLength(3);
    expect(slept).toEqual([5000, 5000]);
  });
});

describe("PST-22.2 refresh and rotation", () => {
  it("PST-22 the refresh is a form POST with the client key, secret and the refresh token", async () => {
    const { client, calls } = make(tokenAnswer(OLD));
    const session = await client.session();
    expect(session).toEqual({
      accessToken: ACCESS,
      refreshExpiresInS: 31536000,
      scopes: ["user.info.basic", "video.publish"],
    });
    expect(calls[0]?.url).toBe("https://open.tiktokapis.com/v2/oauth/token/");
    const body = new URLSearchParams(String(calls[0]?.init.body));
    expect(Object.fromEntries(body)).toEqual({
      client_key: "CLIENT-KEY",
      client_secret: "CLIENT-SECRET-XYZ",
      grant_type: "refresh_token",
      refresh_token: OLD,
    });
    // One refresh per client: the second call uses the cached session.
    await client.session();
    expect(calls).toHaveLength(1);
  });

  it("PST-22.2 the same refresh token is not written back", async () => {
    const { client, secrets } = make(tokenAnswer(OLD));
    await client.session();
    expect(secrets.writes).toEqual([]);
  });

  it("PST-22.2 PST-22.4 a different refresh token is written to the secret before the session is returned", async () => {
    const { client, secrets } = make(tokenAnswer(NEW));
    const session = await client.session();
    expect(session.accessToken).toBe(ACCESS);
    expect(secrets.writes).toEqual([{ name: "TIKTOK_REFRESH_TOKEN", value: NEW }]);
  });

  it("PST-22.4 a transient write error is retried once", async () => {
    const { client, secrets } = make(tokenAnswer(NEW));
    secrets.failures = 1;
    await client.session();
    expect(secrets.writes).toHaveLength(1);
  });

  it("PST-22.4 a failed write stops the session with SecretWriteError (name only) and nothing is cached", async () => {
    const { client, secrets } = make(tokenAnswer(NEW), tokenAnswer(NEW));
    secrets.failures = 5;
    const error = await client.session().catch((e) => e);
    expect(error).toBeInstanceOf(SecretWriteError);
    expect(error.secret).toBe("TIKTOK_REFRESH_TOKEN");
    expect(String(error.message)).not.toContain(NEW);
    expect(secrets.writes).toEqual([]);
  });

  it("PST-20 the client secret, the refresh tokens and the access token are masked", async () => {
    const { client, masked } = make(tokenAnswer(NEW));
    await client.session();
    expect(masked).toEqual(expect.arrayContaining(["CLIENT-SECRET-XYZ", OLD, ACCESS, NEW]));
  });

  it("PST-22 a refused refresh carries the status and the OAuth error code only", async () => {
    const { client } = make(json({ error: "invalid_grant", error_description: "TEXT" }, 400));
    const error = await client.session().catch((e) => e);
    expect(error).toMatchObject({ http_status: 400, code: "invalid_grant" });
    expect(String(error.message)).not.toContain("TEXT");
  });

  it("PST-22 a client without its values fails as not_configured and calls nothing", async () => {
    const s = stub();
    const client = new TiktokClient({
      fetch: s.fetch,
      clientKey: "",
      clientSecret: "",
      refreshToken: "",
      secrets: new MemorySecrets(),
      mask: (v) => v,
    });
    await expect(client.session()).rejects.toMatchObject({ code: "not_configured" });
    expect(s.calls).toHaveLength(0);
  });
});

describe("PST-22.4 the secret writer", () => {
  const writer = (code: number, token = "PAT-SECRET") => {
    const calls: { command: string; args: string[]; env: NodeJS.ProcessEnv; stdin: string }[] = [];
    const run: RunWithStdin = async (command, args, options) => {
      calls.push({ command, args, env: options.env, stdin: options.stdin });
      return { code };
    };
    return { calls, writer: new GhSecretWriter({ repo: "o/ops", token, run }) };
  };

  it("PST-22.4 PST-20 gh secret set gets the value on stdin, never in the arguments, with the PAT as GH_TOKEN", async () => {
    const { calls, writer: w } = writer(0);
    await w.write("TIKTOK_REFRESH_TOKEN", "NEW-VALUE-123");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe("gh");
    expect(calls[0]?.args).toEqual(["secret", "set", "TIKTOK_REFRESH_TOKEN", "--repo", "o/ops"]);
    expect(calls[0]?.stdin).toBe("NEW-VALUE-123");
    expect(calls[0]?.args.join(" ")).not.toContain("NEW-VALUE-123");
    expect(calls[0]?.env.GH_TOKEN).toBe("PAT-SECRET");
  });

  it("PST-22.4 a non-zero exit, a missing PAT and a bad secret name are SecretWriteError without the value", async () => {
    const failing = writer(1).writer;
    const error = await failing.write("TIKTOK_REFRESH_TOKEN", "NEW-VALUE-123").catch((e) => e);
    expect(error).toBeInstanceOf(SecretWriteError);
    expect(String(error.message)).not.toContain("NEW-VALUE-123");
    await expect(writer(0, "").writer.write("TIKTOK_REFRESH_TOKEN", "v")).rejects.toBeInstanceOf(
      SecretWriteError,
    );
    await expect(writer(0).writer.write("lower-case", "v")).rejects.toBeInstanceOf(
      SecretWriteError,
    );
  });
});
