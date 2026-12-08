import { AdminShell } from "@/app/admin/admin-shell";
import { HealthPanel } from "@/app/admin/health-panel";
import {
  CalendarZone,
  FailuresZone,
  PerformanceZone,
  PipelineZone,
  TodayZone,
} from "@/app/admin/overview-zones";
import { PostsPanel } from "@/app/admin/posts-panel";
import { unavailableNote } from "@/app/admin/unavailable-note";
import { requireAdmin } from "@/lib/admin/guard";
import { buildHealth } from "@/lib/admin/health-view";
import { buildOverview } from "@/lib/admin/overview-view";
import { loadPosts } from "@/lib/admin/posts";
import { mergeEntries } from "@/lib/admin/posts-tab-view";
import { loadRecordPrs } from "@/lib/admin/record-prs";
import { loadWorkflows } from "@/lib/admin/workflows";

/**
 * RDS-30, RDS-31, RDS-32: the Overview tab. It reads the post files and the workflow runs only
 * (ADM-16: no other GitHub request). A layout does not hold back its page's data loading, so the
 * guard is awaited here too, before anything is read. Read-only (ADM-04).
 */
export default async function AdminOverviewPage() {
  await requireAdmin();
  const [posts, workflows, prs] = await Promise.all([
    loadPosts(),
    loadWorkflows(),
    loadRecordPrs(),
  ]);
  const now = new Date();
  // RDS-41: open record PRs are posts whose veto window is still open. If they cannot be read,
  // the Overview shows the posts on main as before.
  const merged = mergeEntries(
    posts.status === "ok" ? posts.posts : [],
    prs.status === "ok" ? prs.prs : [],
  );
  const view =
    posts.status === "ok"
      ? buildOverview(merged.entries, posts.invalid, now, merged.unmergedStems)
      : undefined;
  const note = posts.status === "ok" ? null : unavailableNote(posts);
  return (
    <AdminShell title="Admin overview">
      {/* RDS-31 order: Today, Pipeline, Next 7 days, Failures and Workflow health, Posted videos, Performance. */}
      <TodayZone {...(view ? { view } : {})} note={note} />
      <PipelineZone {...(view ? { view } : {})} note={note} />
      <CalendarZone {...(view ? { view } : {})} note={note} />
      <div className="grid gap-4 lg:grid-cols-2">
        <FailuresZone {...(view ? { view } : {})} note={note} />
        {workflows.status === "ok" ? (
          <HealthPanel view={buildHealth(workflows.inputs, now)} />
        ) : (
          <HealthPanel unavailableNote={null} />
        )}
      </div>
      {view ? (
        <PostsPanel title="Posted videos" view={view.posted} />
      ) : (
        <PostsPanel title="Posted videos" unavailableNote={note} />
      )}
      <PerformanceZone />
    </AdminShell>
  );
}
