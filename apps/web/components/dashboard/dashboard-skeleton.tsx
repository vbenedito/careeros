import type { ReactNode } from "react";
import { PageHeader } from "@/components/app/page-header";
import { Skeleton } from "@/components/ui/skeleton";

/** A bordered block like a `Panel`, so the skeleton has the page's shape (RDS-25). */
function PanelSkeleton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={`flex flex-col gap-4 rounded-lg border border-border bg-card p-5 ${className ?? ""}`}
    >
      {children}
    </div>
  );
}

/**
 * DASH-11, RDS-25: the dashboard's loading skeleton, same layout as the page (Today strip, the
 * large chart, two panels side by side, the study calendar). Shown while the period's data loads
 * (`loading.tsx`) and on a first visit until the time zone is known (DASH-07, #70).
 */
export function DashboardSkeleton() {
  return (
    <>
      <PageHeader title="Dashboard" />
      <main className="flex flex-col gap-4 p-4 md:p-6" aria-busy="true">
        <p role="status" className="sr-only">
          Loading your study time…
        </p>
        <PanelSkeleton>
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
            {["today", "period", "problems", "extension"].map((id) => (
              <div key={id} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-9 w-24" />
              </div>
            ))}
          </div>
        </PanelSkeleton>
        <PanelSkeleton>
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-64 w-full md:h-80" />
        </PanelSkeleton>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {["sites", "problems"].map((id) => (
            <PanelSkeleton key={id}>
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-3/5" />
            </PanelSkeleton>
          ))}
        </div>
        <PanelSkeleton>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-32 w-full" />
        </PanelSkeleton>
      </main>
    </>
  );
}
