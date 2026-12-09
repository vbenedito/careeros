/**
 * RDS-50..54: the two admin post actions (save edits to an open record PR, stop a post with
 * `hold`). The request bodies are external input, so they are checked here with strict schemas;
 * `applyPostEdits` builds the edited record from the record at the PR head. Pure: no I/O.
 */
import { z } from "zod";
import { AUTO_MERGE_LEAD_H, POST_PLATFORMS, type PostPlatform, slotInstant } from "./posts";

/** RDS-52: the request body limit. */
export const POST_EDIT_MAX_BYTES = 64 * 1024;

const Sha = z.string().regex(/^[0-9a-f]{40}$/);
// Caps far above the network limits (2200, 5000): the record check (PST-09) and the networks
// judge length; these only keep a request small.
const Caption = z.string().max(10_000);
const Hashtags = z.array(z.string().min(1).max(100)).max(60);

const Common = {
  on: z.boolean().optional(),
  caption: Caption.optional(),
  hashtags: Hashtags.optional(),
};
const PlainEdit = z.object(Common).strict();
const InstagramEdit = z.object({ ...Common, alt_text: z.string().max(5000).optional() }).strict();
const YoutubeEdit = z.object({ ...Common, title: z.string().max(200).optional() }).strict();

/** RDS-50: only the editable fields, per network. Date, time, slug, link and video are not here. */
export const PostEditsSchema = z
  .object({
    instagram: InstagramEdit.optional(),
    tiktok: PlainEdit.optional(),
    youtube: YoutubeEdit.optional(),
    linkedin: PlainEdit.optional(),
  })
  .strict();
export type PostEdits = z.infer<typeof PostEditsSchema>;

/** RDS-52 (3): the PR number, the head SHA and the record blob SHA the editor loaded. */
export const PostEditRequestSchema = z
  .object({
    pr: z.number().int().positive(),
    headSha: Sha,
    blobSha: Sha,
    platforms: PostEditsSchema,
  })
  .strict();
export type PostEditRequest = z.infer<typeof PostEditRequestSchema>;

/**
 * RDS-54: the record PR when the page knows it (open PR, with the head SHA it loaded), or
 * `null` for a merged post: the server finds the merged PR itself.
 */
export const PostHoldRequestSchema = z
  .object({ pr: z.number().int().positive().nullable(), headSha: Sha.nullable() })
  .strict()
  .refine((b) => (b.pr === null) === (b.headSha === null), "pr and headSha go together");
export type PostHoldRequest = z.infer<typeof PostHoldRequestSchema>;

/** RDS-50: edits close at post time − `AUTO_MERGE_LEAD_H` (the auto-merge time). */
export function editsCloseAt(date: string, time: string): Date {
  return new Date(slotInstant(date, time).getTime() - AUTO_MERGE_LEAD_H * 3_600_000);
}

/** "17:00": the São Paulo wall-clock time edits close. */
export function closeTimeLabel(date: string, time: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(editsCloseAt(date, time));
}

export type ApplyResult =
  | { ok: true; record: Record<string, unknown> }
  | { ok: false; failures: string[] };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * RDS-50, RDS-52 (5): the record at the PR head plus the edited fields. Works on the parsed JSON
 * (not the schema output) so the key order of the file stays as it was. On/off switches a network
 * between `ready` and `skipped`; a `draft` network stays as it is. An empty alt text becomes
 * `null`. A network the record does not have cannot be edited. The caller validates the result.
 */
export function applyPostEdits(raw: unknown, edits: PostEdits): ApplyResult {
  if (!isObject(raw) || !isObject(raw.platforms)) return { ok: false, failures: ["schema"] };
  const record = structuredClone(raw);
  const platforms = record.platforms as Record<string, unknown>;
  const failures: string[] = [];
  for (const platform of POST_PLATFORMS) {
    const edit = edits[platform];
    if (edit === undefined) continue;
    const entry = platforms[platform];
    if (!isObject(entry)) {
      failures.push(`${platform}: not in this post`);
      continue;
    }
    if (edit.on !== undefined && entry.status !== "draft")
      entry.status = edit.on ? "ready" : "skipped";
    if (edit.caption !== undefined) entry.caption = edit.caption;
    if (edit.hashtags !== undefined) entry.hashtags = [...edit.hashtags];
    if ("title" in edit && edit.title !== undefined) entry.title = edit.title;
    if ("alt_text" in edit && edit.alt_text !== undefined)
      entry.alt_text = edit.alt_text.trim() === "" ? null : edit.alt_text;
  }
  return failures.length > 0 ? { ok: false, failures } : { ok: true, record };
}

/** The networks a request edits, for the log line (names only, never values). */
export function editedPlatforms(edits: PostEdits): PostPlatform[] {
  return POST_PLATFORMS.filter((p) => edits[p] !== undefined);
}
