import type { ReactNode } from "react";
import { PageHeader } from "@/components/app/page-header";
import { GITHUB_CACHE_S } from "@/lib/admin/config";

/**
 * RDS-30, RDS-32: the top bar with the tab's title, the freshness line under it, then the tab's
 * panels in one column. The `h1` is the title; ADM-20.8 / RDS-32 wording.
 */
export function AdminShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <main className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4 p-4 md:p-6">
        <p className="text-sm text-muted-foreground">
          {`GitHub data is up to ${GITHUB_CACHE_S / 60} minutes old.`}
        </p>
        {children}
      </main>
    </>
  );
}
