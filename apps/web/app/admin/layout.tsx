import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdminSidebar } from "@/components/app/admin-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { requireAdmin } from "@/lib/admin/guard";

/**
 * ADM-02..04: every request under /admin is checked on the server first, and rendered per
 * request (never cached). No title is set here: the 404 for everyone else must be the exact
 * page of an unknown path. The robots value equals the root layout's (LAND-07); it is repeated
 * so the admin pages stay noindex even if that default changes (ADM-03). RDS-30: the frame of
 * the dashboard (rail from 1024 px, drawer below it); each tab page renders its own top bar.
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  return (
    <SidebarProvider>
      <div className="flex min-h-svh">
        <AdminSidebar />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </SidebarProvider>
  );
}
