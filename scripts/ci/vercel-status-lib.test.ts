import { describe, expect, it } from "vitest";
import {
  DEPLOY_POLL_MS,
  DEPLOY_WAIT_MS,
  deployState,
  parseStatuses,
  type ReadResult,
  waitForDeploy,
} from "./vercel-status-lib.ts";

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

describe("ENV-12 smoke: the wait loop", () => {
  /** A fake clock: `sleep` moves it, and the last read repeats for ever. */
  function deps(reads: ReadResult[], newer = false) {
    let time = 0;
    let calls = 0;
    return {
      calls: () => calls,
      time: () => time,
      read: async () => reads[Math.min(calls++, reads.length - 1)] as ReadResult,
      superseded: async () => newer,
      sleep: async (ms: number) => {
        time += ms;
      },
      now: () => time,
    };
  }

  it("ENV-12 polls until the deployment is ready", async () => {
    const d = deps(["waiting", "waiting", "success"]);
    expect(await waitForDeploy(d)).toBe("deployed");
    expect(d.time()).toBe(2 * DEPLOY_POLL_MS);
  });

  it("ENV-12 a failed deployment and a refused read stop at once", async () => {
    const failed = deps(["failed"]);
    expect(await waitForDeploy(failed)).toBe("failed");
    expect(failed.calls()).toBe(1);
    const denied = deps(["denied"], true);
    expect(await waitForDeploy(denied)).toBe("denied");
    expect(denied.calls()).toBe(1);
  });

  it("ENV-12 gives up when the time is up, never later", async () => {
    const d = deps(["waiting"]);
    expect(await waitForDeploy(d)).toBe("timeout");
    expect(d.time()).toBe(DEPLOY_WAIT_MS);
  });

  it("ENV-12 a commit that a newer one replaced on main is not a failure", async () => {
    expect(await waitForDeploy(deps(["failed"], true))).toBe("superseded");
    expect(await waitForDeploy(deps(["waiting"], true))).toBe("superseded");
  });
});
