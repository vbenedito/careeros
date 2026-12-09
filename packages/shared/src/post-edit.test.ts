import { describe, expect, it } from "vitest";
import {
  applyPostEdits,
  closeTimeLabel,
  editsCloseAt,
  PostEditRequestSchema,
  PostHoldRequestSchema,
} from "./post-edit";

const SHA = "a".repeat(40);
const raw = () => ({
  z_first: 1,
  platforms: {
    instagram: { status: "ready", caption: "c", hashtags: [], alt_text: "a" },
    tiktok: { status: "draft", caption: "", hashtags: [] },
  },
});

describe("RDS-50 RDS-52 post edits", () => {
  it("RDS-50 edits close at post time minus AUTO_MERGE_LEAD_H, in São Paulo time", () => {
    expect(editsCloseAt("2030-01-08", "19:00").toISOString()).toBe("2030-01-08T20:00:00.000Z");
    expect(closeTimeLabel("2030-01-08", "19:00")).toBe("17:00");
    expect(closeTimeLabel("2030-01-08", "09:15")).toBe("07:15");
  });

  it("RDS-52 the request carries the PR, the SHAs and only editable fields", () => {
    const ok = { pr: 1, headSha: SHA, blobSha: SHA, platforms: { youtube: { title: "t" } } };
    expect(PostEditRequestSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...ok, headSha: "x" },
      { ...ok, extra: 1 },
      { ...ok, platforms: { instagram: { link: "x" } } },
      { ...ok, platforms: { tiktok: { alt_text: "x" } } },
      { ...ok, platforms: { snapchat: {} } },
      { ...ok, platforms: { instagram: { caption: "x".repeat(10_001) } } },
    ])
      expect(PostEditRequestSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(
        false,
      );
  });

  it("RDS-54 the hold request has both the PR and the head, or neither", () => {
    expect(PostHoldRequestSchema.safeParse({ pr: 3, headSha: SHA }).success).toBe(true);
    expect(PostHoldRequestSchema.safeParse({ pr: null, headSha: null }).success).toBe(true);
    expect(PostHoldRequestSchema.safeParse({ pr: 3, headSha: null }).success).toBe(false);
  });

  it("RDS-50 applyPostEdits keeps key order, leaves a draft as it is and never changes the input", () => {
    const input = raw();
    const out = applyPostEdits(input, {
      instagram: { on: false, caption: "new", alt_text: "" },
      tiktok: { on: true, caption: "x" },
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(Object.keys(out.record)).toEqual(["z_first", "platforms"]);
    const p = out.record.platforms as Record<string, Record<string, unknown>>;
    expect(p.instagram).toMatchObject({ status: "skipped", caption: "new", alt_text: null });
    expect(p.tiktok).toMatchObject({ status: "draft", caption: "x" });
    expect(input.platforms.instagram.caption).toBe("c");
    expect(applyPostEdits(input, { linkedin: { caption: "x" } })).toEqual({
      ok: false,
      failures: ["linkedin: not in this post"],
    });
    expect(applyPostEdits("nope", {}).ok).toBe(false);
  });
});
