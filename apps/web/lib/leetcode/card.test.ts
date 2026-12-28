import { describe, expect, it } from "vitest";
import { cardError, checkUsername, INVALID_USERNAME, nextAllowedOf, outcomeMessage } from "./card";

const AT = "2026-12-28T15:15:00Z";
const context = { timeZone: "UTC", hasImport: false };

describe("LeetCode username card view-model", () => {
  it("DGN-01 DASH-20 the browser check is the server's; spaces around a pasted name are dropped", () => {
    expect(checkUsername("  some_user-9 ")).toEqual({ username: "some_user-9" });
    expect(checkUsername("a".repeat(30))).toEqual({ username: "a".repeat(30) });
    for (const bad of ["", "a b", "a.b", "a".repeat(31)]) {
      expect(checkUsername(bad), bad).toEqual({ error: INVALID_USERNAME });
    }
    expect(INVALID_USERNAME).toBe("Use 1 to 30 letters, numbers, hyphens or underscores.");
  });

  it("DGN-06 DGN-11 DGN-12 every outcome says what happened and what to do", () => {
    const say = (status: "imported" | "not_found" | "unavailable" | "busy" | "turned_off") =>
      outcomeMessage({ status }, "import", context);
    expect(say("imported")).toBe("Profile imported.");
    expect(say("not_found")).toBe(
      "We couldn't find this username, or the profile isn't public. Check the spelling and save it again.",
    );
    expect(say("unavailable")).toBe("Couldn't read the profile now. Try again later.");
    expect(say("busy")).toBe("Busy, try again in a minute.");
    expect(say("turned_off")).toBe("Importing is turned off for now.");
    expect(outcomeMessage({ status: "no_username" }, "import", context)).toBe(
      "Save your LeetCode username first.",
    );
  });

  it("DGN-11 after Save the username is said to be saved; a failed Import again keeps the last import", () => {
    expect(outcomeMessage({ status: "busy" }, "save", context)).toBe(
      "Username saved. Busy, try again in a minute.",
    );
    expect(
      outcomeMessage({ status: "unavailable" }, "import", { ...context, hasImport: true }),
    ).toBe("Couldn't read the profile now. Try again later. Your last import is kept.");
    expect(outcomeMessage({ status: "imported" }, "save", context)).toBe("Profile imported.");
  });

  it("DGN-05 cooldown and attempts give the next allowed time", () => {
    for (const status of ["cooldown", "attempts"] as const) {
      const outcome = { status, nextAllowedAt: AT };
      expect(nextAllowedOf(outcome)).toBe(AT);
      expect(outcomeMessage(outcome, "import", context)).toMatch(
        /next one is possible on Dec 28, 2026, 3:15\sPM UTC\.$/,
      );
    }
    expect(nextAllowedOf({ status: "busy" })).toBeNull();
  });

  it("DASH-20 failed requests: no network, session ended, and the action that failed", () => {
    expect(cardError(null, "save")).toContain("Couldn't reach CareerOS.");
    expect(cardError(401, "import")).toBe("Your session ended. Sign in again.");
    expect(cardError(500, "remove")).toBe("Couldn't remove your username. Try again in a moment.");
  });
});
