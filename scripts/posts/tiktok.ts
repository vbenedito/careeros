/**
 * PST-16, PST-22.2: TikTok Content Posting API, Direct Post as a private video (`SELF_ONLY`).
 * The access token (24 h) is made from the refresh token and never stored; when TikTok returns a
 * different refresh token it is written back to the ops repo secret before anything else uses
 * the session (PST-22.2, PST-22.4). The upload URL works like a bearer link: the caller masks it
 * and keeps it in memory only. Errors carry the HTTP status and the API error code only.
 */
import {
  ApiError,
  type FetchLike,
  readErrorCode,
  timeoutSignal,
  UPLOAD_TIMEOUT_MS,
} from "./mask.ts";
import { SecretWriteError, type SecretWriter } from "./secrets.ts";

export const TIKTOK_BASE = "https://open.tiktokapis.com";
export const TIKTOK_TOKEN_URL = `${TIKTOK_BASE}/v2/oauth/token/`;
export const TIKTOK_REFRESH_SECRET = "TIKTOK_REFRESH_TOKEN";
export const TIKTOK_SCOPE = "video.publish";
/** TikTok's chunk rule: 5 to 64 MB per chunk, the last one up to 128 MB; a smaller file is one chunk. */
export const TIKTOK_CHUNK_MAX = 64_000_000;
/** The caption (title) limit of the init call, in UTF-16 code units. */
export const TIKTOK_TITLE_MAX = 2200;
/** The error of an unaudited client posting to a public account (PST-16). */
export const PRIVATE_ACCOUNT_CODE = "unaudited_client_can_only_post_to_private_accounts";

export interface TiktokSession {
  /** Masked by the client before it is returned. */
  accessToken: string;
  /** Seconds the refresh token still lives, or null when TikTok did not say. */
  refreshExpiresInS: number | null;
  scopes: string[];
}

export interface CreatorInfo {
  username: string | null;
  privacyLevelOptions: string[];
  maxDurationS: number | null;
}

export interface PublishStatus {
  /** `PROCESSING_UPLOAD`, `PROCESSING_DOWNLOAD`, `PUBLISH_COMPLETE`, `FAILED`, ... */
  status: string;
  failReason: string | null;
  /** The public post id; TikTok sends it only once the post is public. */
  publicPostId: string | null;
}

export interface TiktokApi {
  /** One session per client: refresh, then write a rotated refresh token back (throws `SecretWriteError`). */
  session(): Promise<TiktokSession>;
  creatorInfo(token: string): Promise<CreatorInfo>;
  /** Init of a FILE_UPLOAD private post; the caller masks `uploadUrl`. */
  initPost(
    token: string,
    input: { title: string; size: number; aiGenerated?: boolean },
  ): Promise<{ publishId: string; uploadUrl: string }>;
  /** Sends every chunk to the upload URL. */
  upload(uploadUrl: string, bytes: Uint8Array): Promise<void>;
  publishStatus(token: string, publishId: string): Promise<PublishStatus>;
  /** Polls until `PUBLISH_COMPLETE` or `FAILED` or the poll budget ends; returns the last status. */
  waitForStatus(token: string, publishId: string): Promise<PublishStatus>;
}

export interface TiktokOptions {
  fetch: FetchLike;
  clientKey: string;
  clientSecret: string;
  refreshToken: string;
  secrets: SecretWriter;
  /** Masks a value that grants access (PST-20) and returns it. */
  mask: (value: string) => string;
  pollIntervalMs?: number;
  maxPolls?: number;
  chunkRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Title = the TikTok caption and its hashtags (PST-16). */
export function tiktokTitle(entry: { caption: string; hashtags: readonly string[] }): string {
  return entry.hashtags.length === 0
    ? entry.caption
    : `${entry.caption} ${entry.hashtags.join(" ")}`;
}

export interface ChunkPlan {
  chunkSize: number;
  totalChunkCount: number;
  /** Inclusive byte ranges; the last one takes the remainder. */
  ranges: { start: number; end: number }[];
}

/** TikTok's chunk rules: one chunk up to the maximum, else equal chunks and a longer last one. */
export function planChunks(size: number): ChunkPlan {
  if (!Number.isInteger(size) || size <= 0) throw new RangeError("planChunks: empty video");
  const chunkSize = Math.min(size, TIKTOK_CHUNK_MAX);
  const totalChunkCount = Math.floor(size / chunkSize);
  const ranges: ChunkPlan["ranges"] = [];
  for (let i = 0; i < totalChunkCount; i++) {
    ranges.push({
      start: i * chunkSize,
      end: i === totalChunkCount - 1 ? size - 1 : (i + 1) * chunkSize - 1,
    });
  }
  return { chunkSize, totalChunkCount, ranges };
}

export type TiktokOutcome =
  | { kind: "published"; publicPostId: string | null }
  | { kind: "failed"; code: string }
  | { kind: "pending" };

/** PST-16: `PUBLISH_COMPLETE` is published, `FAILED` is failed with the reason code. */
export function tiktokOutcome(status: PublishStatus): TiktokOutcome {
  if (status.status === "PUBLISH_COMPLETE")
    return { kind: "published", publicPostId: status.publicPostId };
  if (status.status === "FAILED") return { kind: "failed", code: status.failReason ?? "failed" };
  return { kind: "pending" };
}

/** The public URL of a post, or null when the username or id has an unexpected shape. */
export function tiktokUrl(username: string | null, postId: string): string | null {
  if (!username || !/^[A-Za-z0-9_.]{1,64}$/.test(username) || !/^\d{1,30}$/.test(postId)) {
    return null;
  }
  return `https://www.tiktok.com/@${username}/video/${postId}`;
}

const safeCode = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(value) ? value : null;

export class TiktokClient implements TiktokApi {
  readonly #o: Required<TiktokOptions>;
  #refreshToken: string;
  #session: TiktokSession | null = null;

  constructor(options: TiktokOptions) {
    this.#o = {
      pollIntervalMs: 5000,
      maxPolls: 12,
      chunkRetries: 3,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      ...options,
    };
    this.#refreshToken = options.refreshToken;
  }

  async session(): Promise<TiktokSession> {
    if (this.#session) return this.#session;
    const o = this.#o;
    if (o.clientKey === "" || o.clientSecret === "" || this.#refreshToken === "") {
      throw new ApiError("TikTok", null, "not_configured");
    }
    o.mask(o.clientSecret);
    o.mask(this.#refreshToken);
    const response = await o.fetch(TIKTOK_TOKEN_URL, {
      method: "POST",
      signal: timeoutSignal(),
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Cache-Control": "no-cache",
      },
      body: new URLSearchParams({
        client_key: o.clientKey,
        client_secret: o.clientSecret,
        grant_type: "refresh_token",
        refresh_token: this.#refreshToken,
      }).toString(),
    });
    if (!response.ok) throw new ApiError("TikTok", response.status, await readErrorCode(response));
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (typeof body?.error === "string") {
      throw new ApiError("TikTok", response.status, safeCode(body.error));
    }
    if (typeof body?.access_token !== "string" || body.access_token === "") {
      throw new ApiError("TikTok", response.status, "no_access_token");
    }
    const accessToken = o.mask(body.access_token);
    // PST-22.2: a different refresh token is saved before any upload, or the run stops.
    const next = body.refresh_token;
    if (typeof next === "string" && next !== "" && next !== this.#refreshToken) {
      o.mask(next);
      await this.#saveRotated(next);
      this.#refreshToken = next;
    }
    const expires = body.refresh_expires_in;
    this.#session = {
      accessToken,
      refreshExpiresInS: typeof expires === "number" && expires > 0 ? expires : null,
      scopes: typeof body.scope === "string" ? body.scope.split(/[\s,]+/).filter(Boolean) : [],
    };
    return this.#session;
  }

  /** One retry: a transient GitHub error must not cost the only copy of the new token. */
  async #saveRotated(value: string): Promise<void> {
    try {
      await this.#o.secrets.write(TIKTOK_REFRESH_SECRET, value);
    } catch {
      try {
        await this.#o.secrets.write(TIKTOK_REFRESH_SECRET, value);
      } catch {
        throw new SecretWriteError(TIKTOK_REFRESH_SECRET);
      }
    }
  }

  async #call(
    path: string,
    token: string,
    body: Record<string, unknown> | null,
  ): Promise<{ data: Record<string, unknown>; raw: string }> {
    const response = await this.#o.fetch(`${TIKTOK_BASE}${path}`, {
      method: "POST",
      signal: timeoutSignal(),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify(body ?? {}),
    });
    if (!response.ok) throw new ApiError("TikTok", response.status, await readErrorCode(response));
    // The raw text is kept: JSON.parse rounds post ids above 2^53.
    const raw = await response.text().catch(() => "");
    type Answer = { data?: unknown; error?: { code?: unknown } | null } | null;
    let parsed = null as Answer;
    try {
      parsed = JSON.parse(raw) as Answer;
    } catch {
      // not JSON: handled below as an empty answer
    }
    // TikTok answers `error.code = "ok"` on success; anything else is a failure even at HTTP 200.
    const code = parsed?.error?.code;
    if (typeof code === "string" && code !== "ok") {
      throw new ApiError("TikTok", response.status, safeCode(code));
    }
    const data = parsed?.data;
    return { data: data && typeof data === "object" ? (data as Record<string, unknown>) : {}, raw };
  }

  async creatorInfo(token: string): Promise<CreatorInfo> {
    const { data } = await this.#call("/v2/post/publish/creator_info/query/", token, null);
    const options = Array.isArray(data.privacy_level_options) ? data.privacy_level_options : [];
    const max = data.max_video_post_duration_sec;
    return {
      username: typeof data.creator_username === "string" ? data.creator_username : null,
      privacyLevelOptions: options.filter((v): v is string => typeof v === "string"),
      maxDurationS: typeof max === "number" ? max : null,
    };
  }

  async initPost(
    token: string,
    input: { title: string; size: number; aiGenerated?: boolean },
  ): Promise<{ publishId: string; uploadUrl: string }> {
    const plan = planChunks(input.size);
    const { data } = await this.#call("/v2/post/publish/video/init/", token, {
      post_info: {
        title: input.title,
        privacy_level: "SELF_ONLY",
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
        brand_content_toggle: false,
        brand_organic_toggle: false,
        is_aigc: input.aiGenerated === true, // the "AI-generated" label (#375, PST-15)
      },
      source_info: {
        source: "FILE_UPLOAD",
        video_size: input.size,
        chunk_size: plan.chunkSize,
        total_chunk_count: plan.totalChunkCount,
      },
    });
    if (typeof data.publish_id !== "string" || data.publish_id === "") {
      throw new ApiError("TikTok", 200, "no_publish_id");
    }
    if (typeof data.upload_url !== "string" || !data.upload_url.startsWith("https://")) {
      throw new ApiError("TikTok", 200, "no_upload_url");
    }
    return { publishId: data.publish_id, uploadUrl: data.upload_url };
  }

  async upload(uploadUrl: string, bytes: Uint8Array): Promise<void> {
    const plan = planChunks(bytes.byteLength);
    for (const range of plan.ranges) {
      const chunk = bytes.subarray(range.start, range.end + 1);
      for (let attempt = 1; ; attempt++) {
        let status: number | null = null;
        try {
          const response = await this.#o.fetch(uploadUrl, {
            method: "PUT",
            signal: timeoutSignal(UPLOAD_TIMEOUT_MS),
            headers: {
              "Content-Type": "video/mp4",
              "Content-Length": String(chunk.byteLength),
              "Content-Range": `bytes ${range.start}-${range.end}/${bytes.byteLength}`,
            },
            body: chunk as unknown as NonNullable<RequestInit["body"]>,
          });
          if (response.ok) break;
          status = response.status;
          // 4xx is final (the URL expired or the range was refused); 5xx may pass on a retry.
          if (status < 500 || attempt >= this.#o.chunkRetries) {
            throw new ApiError("TikTok", status, await readErrorCode(response));
          }
        } catch (error) {
          if (error instanceof ApiError || attempt >= this.#o.chunkRetries) throw error;
        }
        await this.#o.sleep(2000);
      }
    }
  }

  async publishStatus(token: string, publishId: string): Promise<PublishStatus> {
    const { data, raw } = await this.#call("/v2/post/publish/status/fetch/", token, {
      publish_id: publishId,
    });
    if (typeof data.status !== "string") throw new ApiError("TikTok", 200, "bad_status");
    // TikTok spells the field `publicaly_available_post_id` in its reference; both are read.
    // The id is an int64: it is read from the raw text, never from the parsed number.
    const idMatch = /"(?:publicaly|publicly)_available_post_id"\s*:\s*\[\s*"?(\d{1,30})"?/.exec(
      raw,
    );
    return {
      status: data.status,
      failReason: safeCode(data.fail_reason),
      publicPostId: idMatch?.[1] ?? null,
    };
  }

  async waitForStatus(token: string, publishId: string): Promise<PublishStatus> {
    let last = await this.publishStatus(token, publishId);
    for (let i = 1; i < this.#o.maxPolls && tiktokOutcome(last).kind === "pending"; i++) {
      await this.#o.sleep(this.#o.pollIntervalMs);
      last = await this.publishStatus(token, publishId);
    }
    return last;
  }
}
