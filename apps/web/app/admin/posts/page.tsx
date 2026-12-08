import { AdminShell } from "@/app/admin/admin-shell";
import { requireAdmin } from "@/lib/admin/guard";

/** RDS-30: the Posts tab. An empty shell until the read view (RDS-40..43, #343); no data is read. */
export default async function AdminPostsPage() {
  await requireAdmin();
  return (
    <AdminShell title="Admin posts">
      <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-5 text-card-foreground">
        <h2 className="text-base font-semibold">Posts</h2>
        <p className="text-sm text-muted-foreground">
          The list of posts and their steps will appear here. Today's posts are on the Overview.
        </p>
      </section>
    </AdminShell>
  );
}
