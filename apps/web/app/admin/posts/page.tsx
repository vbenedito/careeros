import { AdminShell } from "@/app/admin/admin-shell";
import { Unavailable } from "@/app/admin/panel-parts";
import { PostsTab } from "@/app/admin/posts-tab";
import { unavailableNote } from "@/app/admin/unavailable-note";
import { requireAdmin } from "@/lib/admin/guard";
import { loadPosts } from "@/lib/admin/posts";
import { buildPostsTab, parseTabParams } from "@/lib/admin/posts-tab-view";
import { loadRecordPrs } from "@/lib/admin/record-prs";
import { postEditingConfigured } from "@/lib/env";

/**
 * RDS-40..43: the Posts tab, read view. It reads the post files on `main` and the open record PRs
 * (ADM-16: the same cached requests as the Overview). The guard is awaited here too: a layout does
 * not hold back its page's data loading. The page itself only reads; the editor's two actions are
 * the route handlers under `[stem]/` (RDS-52, RDS-54). Only whether the write token exists is read
 * here, never the token.
 */
export default async function AdminPostsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  await requireAdmin();
  const params = parseTabParams((await searchParams) ?? {});
  const [posts, prs] = await Promise.all([loadPosts(), loadRecordPrs()]);
  if (posts.status !== "ok")
    return (
      <AdminShell title="Admin posts">
        <Unavailable what="Posts" note={unavailableNote(posts)} />
      </AdminShell>
    );
  const prsOk = prs.status === "ok";
  const view = buildPostsTab({
    main: posts.posts,
    prs: prsOk ? prs.prs : [],
    invalid: [...posts.invalid, ...(prsOk ? prs.invalid : [])],
    now: new Date(),
    params,
    editing: postEditingConfigured(),
  });
  return (
    <AdminShell title="Admin posts">
      <PostsTab view={view} prsUnavailable={prsOk ? null : { note: unavailableNote(prs) }} />
    </AdminShell>
  );
}
