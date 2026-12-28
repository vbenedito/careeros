import { PageHeader } from "@/components/app/page-header";
import { Skeleton } from "@/components/ui/skeleton";

/** DGN-46: the loading skeleton, in the shape of the page (strip, summary, metrics, topics). */
export function DiagnosisSkeleton() {
  return (
    <>
      <PageHeader title="Diagnosis" />
      <main className="flex max-w-4xl flex-col gap-4 p-4 md:p-6" aria-busy="true">
        <p role="status" className="sr-only">
          Loading your diagnosis…
        </p>
        {["solved", "summary", "metrics", "topics"].map((id) => (
          <div key={id} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        ))}
      </main>
    </>
  );
}
