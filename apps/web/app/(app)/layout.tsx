import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppSidebar } from "@/components/app/app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { diagnosisEnabled } from "@/lib/env";
import { getCurrentUser } from "@/lib/supabase/server";

/**
 * Signed-in frame (RDS-20, DASH-01..03): the icon rail from 1024 px, a top bar with the drawer
 * below it; Dashboard, Diagnosis, Settings and Connect share it. The proxy guards these routes too (AUTH-03).
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  return (
    <SidebarProvider>
      <div className="flex min-h-svh">
        {/* DGN-56: read per request (the session cookie makes this layout dynamic). */}
        <AppSidebar email={user.email ?? "Account"} diagnosis={diagnosisEnabled()} />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </SidebarProvider>
  );
}
