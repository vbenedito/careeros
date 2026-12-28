// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageHeader } from "@/components/app/page-header";
import { SidebarProvider } from "@/components/ui/sidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "system", setTheme: () => {} }) }));

import { AppSidebar } from "./app-sidebar";

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

function frame(diagnosis = true) {
  return render(
    <SidebarProvider>
      <AppSidebar email="a@example.test" diagnosis={diagnosis} />
      <PageHeader title="Dashboard" actions={<span>period</span>} />
    </SidebarProvider>,
  );
}

describe("RDS-20 frame: rail from 1024 px, top bar and drawer below", () => {
  it("RDS-20 DASH-01 DGN-45 the rail lists Dashboard, Diagnosis and Settings with the current page marked, and is hidden below lg", () => {
    frame();
    const rail = screen.getByRole("navigation", { hidden: true, name: "Main navigation" });
    expect(rail.className).toContain("hidden");
    expect(rail.className).toContain("lg:flex");
    const links = within(rail).getAllByRole("link", { hidden: true });
    expect(links.map((l) => l.textContent)).toEqual(["Dashboard", "Diagnosis", "Settings"]);
    expect(links[0]?.getAttribute("aria-current")).toBe("page");
    expect(links[0]?.getAttribute("title")).toBe("Dashboard");
  });

  it("RDS-20 DASH-02 the top bar has the menu button below lg; it opens the drawer with the same links", async () => {
    frame();
    const trigger = screen.getByRole("button", { name: "Open menu" });
    expect(trigger.className).toContain("lg:hidden");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);
    const drawer = await screen.findByRole("dialog", { name: "Main navigation" });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const links = within(drawer).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Dashboard", "Diagnosis", "Settings"]);
    // RDS-06: the drawer's links are at least 44 px.
    for (const link of links) expect(link.className).toContain("min-h-11");
    expect(drawer.className).toContain("lg:hidden");
  });

  it("DGN-56 off: no Diagnosis item in the rail or the drawer", async () => {
    frame(false);
    const rail = screen.getByRole("navigation", { hidden: true, name: "Main navigation" });
    expect(within(rail).queryByRole("link", { hidden: true, name: "Diagnosis" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const drawer = await screen.findByRole("dialog", { name: "Main navigation" });
    expect(
      within(drawer)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Dashboard", "Settings"]);
  });

  it("RDS-20 the top bar has the title as the page's one h1, the actions and the theme toggle", () => {
    frame();
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
      "Dashboard",
    ]);
    expect(screen.getByText("period")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Theme" })).toBeTruthy();
  });

  it("RDS-20 the user menu is in the rail and in the drawer, named 'Account menu'", async () => {
    frame();
    expect(screen.getAllByRole("button", { hidden: true, name: "Account menu" }).length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    await screen.findByRole("dialog", { name: "Main navigation" });
    expect(screen.getAllByRole("button", { hidden: true, name: "Account menu" }).length).toBe(2);
  });
});
