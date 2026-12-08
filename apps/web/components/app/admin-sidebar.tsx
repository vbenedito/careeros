"use client";

import { Coins, FileText, LayoutDashboard, LayoutGrid, Video, Wrench } from "lucide-react";
import { usePathname } from "next/navigation";
import { SideRail, type SideRailItem } from "@/components/ui/side-rail";
import { Sidebar, SidebarItem, SidebarSection } from "@/components/ui/sidebar";
import { buildRailItems } from "@/lib/ui/rail";
import { Logo } from "./app-sidebar";

/** RDS-30: the tabs are routes; the rail lists them. The last link goes back to the dashboard. */
const NAV: readonly SideRailItem[] = [
  { href: "/admin", label: "Overview", exact: true, icon: <LayoutGrid /> },
  { href: "/admin/posts", label: "Posts", icon: <Video /> },
  { href: "/admin/engineering", label: "Engineering", icon: <Wrench /> },
  { href: "/admin/cost", label: "Cost", icon: <Coins /> },
  { href: "/admin/docs", label: "Docs", icon: <FileText /> },
  { href: "/dashboard", label: "Dashboard", icon: <LayoutDashboard /> },
];

/** RDS-20, RDS-30: the same frame as the dashboard: the rail from 1024 px, the drawer below it. */
export function AdminSidebar() {
  const pathname = usePathname();
  const items = buildRailItems(NAV, pathname);
  return (
    <>
      <SideRail
        label="Main navigation"
        pathname={pathname}
        items={NAV}
        header={<Logo />}
        className="sticky top-0 h-svh"
      />
      <Sidebar label="Main navigation">
        <SidebarSection className="h-14 flex-row items-center px-3">
          <Logo />
          <span className="font-semibold tracking-tight">
            Career<span className="text-primary">OS</span>
          </span>
        </SidebarSection>
        <nav aria-label="Admin pages" className="flex-1">
          <SidebarSection>
            {items.map((item, i) => (
              <SidebarItem
                key={item.href}
                href={item.href}
                label={item.label}
                icon={NAV[i]?.icon}
                active={item.active}
              />
            ))}
          </SidebarSection>
        </nav>
      </Sidebar>
    </>
  );
}
