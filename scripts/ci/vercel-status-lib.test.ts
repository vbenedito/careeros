import { describe, expect, it } from "vitest";
import { deployState, parseStatuses } from "./vercel-status-lib.ts";

const ours = (state: string) => ({ context: "Vercel – careeros", state });
const other = (state: string) => ({ context: "Vercel – careeros-vvwz", state });

describe("ENV-12 smoke: wait for the production deployment", () => {
  it("ENV-12 waits while Vercel has written nothing or only pending", () => {
    expect(deployState([], "careeros")).toBe("waiting");
    expect(deployState([ours("pending")], "careeros")).toBe("waiting");
  });

  it("ENV-12 the newest status counts, so success after pending is success", () => {
    expect(deployState([ours("success"), ours("pending")], "careeros")).toBe("success");
    expect(deployState([ours("pending"), ours("failure")], "careeros")).toBe("waiting");
  });

  it("ENV-12 a failed deployment is reported as failed", () => {
    expect(deployState([ours("failure"), ours("pending")], "careeros")).toBe("failed");
    expect(deployState([ours("error")], "careeros")).toBe("failed");
  });

  it("ENV-12 another project's status or another app's status never counts", () => {
    expect(deployState([other("failure"), ours("success")], "careeros")).toBe("success");
    expect(deployState([other("success"), ours("pending")], "careeros")).toBe("waiting");
    expect(deployState([{ context: "ci/other", state: "failure" }], "careeros")).toBe("waiting");
  });

  it("ENV-12 with one connected project Vercel's status has no project name", () => {
    expect(deployState([{ context: "Vercel", state: "success" }], "careeros")).toBe("success");
  });

  it("ENV-12 keeps only context and state, and refuses another shape", () => {
    expect(parseStatuses([{ ...ours("success"), id: 1, target_url: "https://x" }])).toEqual([
      ours("success"),
    ]);
    expect(parseStatuses({ message: "Not Found" })).toBeNull();
    expect(parseStatuses([{ context: "Vercel" }])).toBeNull();
    expect(parseStatuses([null])).toBeNull();
  });
});
