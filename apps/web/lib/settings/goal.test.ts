import { describe, expect, it } from "vitest";
import { GOAL_COPY, goalError, parseGoal, targetsText } from "./goal";

describe("diagnosis goal view-model", () => {
  it("DGN-49 a whole number from 10 to 100", () => {
    expect([parseGoal("10"), parseGoal(" 100 "), parseGoal("30")]).toEqual([10, 100, 30]);
    for (const bad of ["", "9", "101", "30.5", "-30", "3e1", "abc"]) {
      expect(parseGoal(bad), bad).toBeNull();
    }
    expect(GOAL_COPY.invalid).toBe("Enter a whole number from 10 to 100.");
  });

  it("DGN-49 the three targets", () => {
    expect(targetsText(30)).toBe(
      "Targets: 30 per core topic, 15 per important topic, 8 per smaller topic.",
    );
  });

  it("DGN-49 DASH-20 error texts", () => {
    expect(goalError(null)).toContain("Couldn't reach CareerOS.");
    expect(goalError(401)).toBe("Your session ended. Sign in again.");
    expect(goalError(500)).toBe("Couldn't save this setting. Try again in a moment.");
  });
});
