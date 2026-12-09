import { ArrowLeft, ExternalLink } from "lucide-react";
import { Unavailable } from "@/app/admin/panel-parts";
import { PostEditor } from "@/app/admin/post-editor";
import { Panel } from "@/components/ui/panel";
import { StatusWord } from "@/components/ui/status-word";
import type { ListRow, NetworkView, PostDetail, PostsTabView } from "@/lib/admin/posts-tab-view";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const LINK = `inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-primary underline-offset-4 hover:underline ${FOCUS}`;

/** RDS-40: Upcoming, Published, Failed, All. Links, not buttons: the page needs no script. */
export function FilterLinks({ filters }: { filters: PostsTabView["filters"] }) {
  return (
    <nav aria-label="Show" className="flex flex-wrap gap-1 rounded-lg border border-border p-1">
      {filters.map((f) => (
        <a
          key={f.id}
          href={f.href}
          aria-current={f.current ? "true" : undefined}
          className={`inline-flex min-h-11 items-center rounded-md px-4 text-sm ${FOCUS} ${
            f.current ? "bg-muted font-semibold text-foreground underline" : "text-muted-foreground"
          }`}
        >
          {f.label}
        </a>
      ))}
    </nav>
  );
}

function Row({ row }: { row: ListRow }) {
  return (
    <li>
      <a
        href={row.href}
        aria-current={row.current ? "true" : undefined}
        className={`flex min-h-11 flex-col gap-1 rounded-lg border p-3 ${FOCUS} ${
          row.current ? "border-primary bg-muted" : "border-border bg-card"
        }`}
      >
        <span className="text-xs text-muted-foreground tabular-nums">{row.when}</span>
        <span className="min-w-0 break-words text-sm font-medium">{row.title}</span>
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          {row.cells.map((c) => (
            <StatusWord
              key={c.platform}
              tone={c.tone}
              word={`${c.name}: ${c.word}${c.httpNote !== null ? ` (${c.httpNote})` : ""}`}
              className="text-xs"
            />
          ))}
        </span>
      </a>
    </li>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-sm">{children}</dd>
    </div>
  );
}

function Network({ n }: { n: NetworkView }) {
  return (
    <dl className="flex min-w-0 flex-col gap-4">
      <Field label="Status">{n.onWord}</Field>
      {n.title !== null && <Field label="Title">{n.title}</Field>}
      <Field label={n.captionLabel}>
        <span className="whitespace-pre-wrap">{n.caption}</span>
        <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
          {n.overLimit ? `${n.count}, over the limit` : n.count}
        </span>
      </Field>
      <Field label="Hashtags">
        {n.hashtags.length === 0 ? (
          "None"
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {n.hashtags.map((h) => (
              <li
                key={h}
                className="min-w-0 break-words rounded-full border border-border px-3 py-1"
              >
                {h}
              </li>
            ))}
          </ul>
        )}
      </Field>
      {n.platform === "instagram" && <Field label="Alt text">{n.altText ?? "None"}</Field>}
      <Field label="Link">{n.link ?? "None"}</Field>
    </dl>
  );
}

function PostView({ post }: { post: PostDetail }) {
  const active = post.networks.find((n) => n.current);
  return (
    <Panel title={post.title} id="post" className="min-w-0">
      <p className="min-w-0 break-words text-sm text-muted-foreground">
        {`${post.stem}, format ${post.format}, pillar ${post.pillar}`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <a href={post.backHref} className={`${LINK} lg:hidden`}>
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Back to posts
        </a>
        {post.prUrl !== null && (
          <a href={post.prUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
            Open PR on GitHub
            <ExternalLink aria-hidden="true" className="size-3.5" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </div>
      {post.readOnlyLine !== null && <p className="text-sm font-medium">{post.readOnlyLine}</p>}
      <ol
        aria-label="Pipeline steps"
        className="grid grid-cols-[repeat(auto-fit,minmax(min(9.5rem,100%),1fr))] gap-2"
      >
        {post.steps.map((s) => (
          <li
            key={s.label}
            className="flex min-w-0 flex-col gap-1 rounded-lg border border-border p-3"
          >
            <span className="min-w-0 break-words text-sm">{s.label}</span>
            {s.detail !== null && (
              <span className="text-xs text-muted-foreground tabular-nums">{s.detail}</span>
            )}
            <StatusWord tone={s.tone} word={s.word} />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-6">
        <dl className="flex min-w-0 flex-[1_1_12rem] flex-col gap-3 sm:max-w-56">
          <Field label="Video file">{post.videoFile}</Field>
          <Field label="Music">{post.musicLine}</Field>
          <Field label="Date">
            <span className="tabular-nums">{post.date}</span>
          </Field>
          <Field label="Time, São Paulo">
            <span className="tabular-nums">{post.time}</span>
          </Field>
        </dl>
        <div className="flex min-w-0 flex-[2_1_18rem] flex-col gap-4">
          {(post.editor !== null || post.hold !== null) && (
            <PostEditor
              key={`${post.editor?.headSha ?? "read-only"}-${post.hold?.headSha ?? ""}`}
              editor={post.editor}
              hold={post.hold}
            />
          )}
          {post.editor === null && (
            <nav aria-label="Network" className="flex flex-wrap gap-1 border-b border-border pb-3">
              {post.networks.map((n) => (
                <a
                  key={n.platform}
                  href={n.href}
                  aria-current={n.current ? "true" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-md px-4 text-sm ${FOCUS} ${
                    n.current
                      ? "bg-muted font-semibold text-foreground underline"
                      : "text-muted-foreground"
                  }`}
                >
                  {n.name}
                </a>
              ))}
            </nav>
          )}
          {post.editor === null && active && <Network n={active} />}
        </div>
      </div>
    </Panel>
  );
}

/**
 * RDS-40..43: the Posts tab. From 1024 px the list is on the left and the post on the right; below
 * it the selected post is its own view (the list is hidden) with a "Back to posts" link. RDS-50..54:
 * while edits are open the network fields are the client editor (Save changes, Stop this post); a
 * merged post that is not out yet keeps only Stop this post. Everything else is the read view.
 */
export function PostsTab({
  view,
  prsUnavailable,
}: {
  view: PostsTabView;
  /** The open PR read failed: the posts on `main` still show. */
  prsUnavailable: { note: string | null } | null;
}) {
  const showList = view.selected === null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{view.intro}</p>
        <FilterLinks filters={view.filters} />
      </div>
      {prsUnavailable !== null && (
        <Unavailable what="Open pull requests" note={prsUnavailable.note} />
      )}
      {view.invalid.length > 0 && (
        <p className="min-w-0 break-words text-xs text-muted-foreground">
          {`Skipped invalid ${view.invalid.length === 1 ? "file" : "files"}: ${view.invalid.join(", ")}`}
        </p>
      )}
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
        <section aria-label="Post list" className={`min-w-0 ${showList ? "" : "hidden lg:block"}`}>
          <h2 className="sr-only">Posts</h2>
          {view.rows.length === 0 ? (
            <p className="text-sm">{view.emptyText}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {view.rows.map((row) => (
                <Row key={row.stem} row={row} />
              ))}
            </ul>
          )}
        </section>
        <div className={`min-w-0 ${showList ? "hidden lg:block" : ""}`}>
          {view.selected === null ? (
            <p className="text-sm text-muted-foreground">Select a post to see its steps.</p>
          ) : (
            <PostView post={view.selected} />
          )}
        </div>
      </div>
    </>
  );
}
