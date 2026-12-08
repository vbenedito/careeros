// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const status = vi.hoisted(() => ({
  value: { kind: "checking" } as { kind: string; email?: string },
}));
vi.mock("@/components/app/extension-status", () => ({ useExtensionStatus: () => status.value }));

import { TodayStripLive } from "./today-strip-live";

const props = {
  extensionId: "a".repeat(32),
  userEmail: "a@example.test",
  todaySeconds: 4320,
  periodLabel: "This week",
  periodSeconds: 24000,
  problemsStudied: 14 as number | null,
};

afterEach(cleanup);

describe("RDS-21 Today strip with the extension status", () => {
  it("RDS-21 shows Today, the period, problems studied and the extension, with testids the E2E reads", () => {
    status.value = { kind: "connected", email: "a@example.test" };
    render(<TodayStripLive {...props} />);
    expect(screen.getByTestId("card-today-value").textContent).toBe("1h 12m");
    expect(screen.getByTestId("card-period-value").textContent).toBe("6h 40m");
    expect(screen.getByText("This week")).toBeTruthy();
    expect(screen.getByText("Problems studied")).toBeTruthy();
    expect(screen.getByTestId("card-problems-value").textContent).toBe("14");
    expect(screen.getByTestId("card-extension-value").textContent).toBe("Connected");
    expect(screen.getByText("as a@example.test")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Connect the extension" })).toBeNull();
  });

  it("RDS-21 DASH-11 a missing extension says 'Not installed' and offers Connect (to /connect)", () => {
    status.value = { kind: "not-installed" };
    render(<TodayStripLive {...props} problemsStudied={null} />);
    expect(screen.getByTestId("card-extension-value").textContent).toBe("Not installed");
    expect(screen.queryByText("Problems studied")).toBeNull();
    expect(screen.getByRole("link", { name: "Connect the extension" }).getAttribute("href")).toBe(
      "/connect",
    );
  });

  it("RDS-21 on a phone there is no Connect link, only the line about Chrome on a computer", () => {
    status.value = { kind: "unsupported-device" };
    render(<TodayStripLive {...props} />);
    expect(screen.getByText("Tracking runs in Chrome on a computer")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Connect the extension" })).toBeNull();
  });
});
