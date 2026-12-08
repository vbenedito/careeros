import type { ReactNode } from "react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { ThemeToggle } from "./theme-toggle";

/**
 * RDS-20, DASH-03: the top bar. From 1024 px (the rail is on the left): page title, the page's
 * actions (the period selector) and the theme toggle. Below it: the menu button that opens the
 * drawer, then the same. The header wraps by its own width (container query), not the window's;
 * when narrow, the actions move to a second row so nothing ever overflows the page.
 */
export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <header className="@container/header border-b border-border">
      <div className="flex min-h-14 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 md:px-6">
        <SidebarTrigger className="-ml-2" />
        <h1 className="truncate text-xl font-semibold tracking-tight">{title}</h1>
        {actions ? (
          <div className="order-last flex w-full justify-center @2xl/header:order-none @2xl/header:ml-auto @2xl/header:w-auto">
            {actions}
          </div>
        ) : null}
        {/* Wide with actions: the actions take the free space (ml-auto) and the toggle follows. */}
        <div className={actions ? "ml-auto @2xl/header:order-last @2xl/header:ml-0" : "ml-auto"}>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
