// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LayoutDashboard } from "lucide-react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Sidebar, SidebarItem, SidebarProvider, SidebarTrigger } from "./sidebar";

let onChange: (() => void) | undefined;
let matches = false;

beforeEach(() => {
  matches = false;
  window.matchMedia = ((query: string) => ({
    get matches() {
      return matches;
    },
    media: query,
    addEventListener: (_: string, fn: () => void) => {
      onChange = fn;
    },
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

function shell() {
  return render(
    <SidebarProvider>
      <Sidebar label="Main navigation">
        <SidebarItem href="/dashboard" label="Dashboard" icon={<LayoutDashboard />} active />
      </Sidebar>
      <SidebarTrigger />
    </SidebarProvider>,
  );
}

describe("navigation drawer below the rail (RDS-20, DASH-02)", () => {
  it("DASH-02 the trigger opens a drawer named 'Main navigation' and Escape closes it", async () => {
    shell();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(await screen.findByRole("dialog", { name: "Main navigation" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Dashboard" }).getAttribute("aria-current")).toBe(
      "page",
    );
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("DASH-02 the label is 'Open menu' also before hydration (the button is hidden from 1024 px by CSS)", () => {
    const html = renderToString(
      <SidebarProvider>
        <SidebarTrigger />
      </SidebarProvider>,
    );
    expect(html).toContain('aria-label="Open menu"');
    expect(html).not.toContain("Collapse sidebar");
    expect(html).toContain("lg:hidden");
  });

  it("RDS-20 the drawer closes by itself when the window grows to the rail's width", async () => {
    shell();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    await screen.findByRole("dialog");
    matches = true;
    fireEvent(window, new Event("resize"));
    act(() => onChange?.());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
