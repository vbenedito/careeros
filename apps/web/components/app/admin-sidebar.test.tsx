// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";

const path = vi.hoisted(() => ({ current: "/admin" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

import { AdminSidebar } from "./admin-sidebar";

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const rail = () => {
  render(
    <SidebarProvider>
      <AdminSidebar />
    </SidebarProvider>,
  );
  return within(screen.getByRole("navigation", { hidden: true, name: "Main navigation" }));
};

describe("RDS-30 admin rail", () => {
  it("RDS-30 the rail lists the five tabs as routes, from lg up", () => {
    const links = rail().getAllByRole("link", { hidden: true });
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Overview", "/admin"],
      ["Posts", "/admin/posts"],
      ["Engineering", "/admin/engineering"],
      ["Cost", "/admin/cost"],
      ["Docs", "/admin/docs"],
      ["Dashboard", "/dashboard"],
    ]);
    expect(links[0]?.getAttribute("aria-current")).toBe("page");
  });

  it("RDS-30 on a sub-route only that tab is current, never Overview as well", () => {
    path.current = "/admin/cost";
    const links = rail().getAllByRole("link", { hidden: true });
    const current = links.filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.textContent)).toEqual(["Cost"]);
    path.current = "/admin";
  });
});
