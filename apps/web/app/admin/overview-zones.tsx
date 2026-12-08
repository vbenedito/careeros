import { ExternalLink } from "lucide-react";
import { Unavailable } from "@/app/admin/panel-parts";
import { BigStat } from "@/components/ui/big-stat";
import { LaneCalendar } from "@/components/ui/lane-calendar";
import { Panel } from "@/components/ui/panel";
import { StatusWord } from "@/components/ui/status-word";
import type { OverviewView, TodayItem } from "@/lib/admin/overview-view";
import { buildStat } from "@/lib/ui/stat";

/** Shown inside a zone whose source (the post files) could not be read (ADM-21). */
export function PostsUnavailable({ note }: { note: string | null }) {
  return <Unavailable what="Posts" note={note} />;
}

function OpenThePost({ item }: { item: TodayItem }) {
  if (item.url === null) return null;
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open the post: ${item.title} on ${item.name} (opens in a new tab)`}
      className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      Open the post
      <ExternalLink aria-hidden="true" className="size-3.5" />
    </a>
  );
}

/** RDS-31 (1): today's post per network, with time and status word. */
export function TodayZone({ view, note }: { view?: OverviewView; note: string | null }) {
  return (
    <Panel title="Today" data-testid="overview-today">
      {view === undefined ? (
        <PostsUnavailable note={note} />
      ) : view.today.items.length === 0 ? (
        <p className="text-sm">No post today.</p>
      ) : (
        <ul className="flex flex-col">
          {view.today.items.map((item) => (
            <li
              key={item.key}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border py-2 first:pt-0 last:border-b-0"
            >
              <span className="w-24 shrink-0 text-sm font-medium">{item.name}</span>
              <span className="tabular-nums text-sm text-muted-foreground">{item.time}</span>
              <span className="min-w-0 flex-1 basis-40 text-sm text-muted-foreground">
                {item.title}
              </span>
              <span className="flex flex-col">
                <StatusWord tone={item.tone} word={item.word} />
                {item.note ? (
                  <span className="text-xs text-muted-foreground">{item.note}</span>
                ) : null}
              </span>
              <OpenThePost item={item} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** RDS-31 (2): a count per effective status, all posts. */
export function PipelineZone({ view, note }: { view?: OverviewView; note: string | null }) {
  return (
    <Panel title="Pipeline, all posts" data-testid="overview-pipeline">
      {view === undefined ? (
        <PostsUnavailable note={note} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
            {view.counts.map((c) => (
              <BigStat
                key={c.status}
                stat={buildStat({ label: c.label, value: c.count })}
                primary={c.status === "published" && c.count > 0}
              />
            ))}
          </dl>
          {view.unknownCount > 0 ? (
            <p className="text-sm text-muted-foreground">{unknownSentence(view.unknownCount)}</p>
          ) : null}
        </>
      )}
    </Panel>
  );
}

/** RDS-31 (3): the next 7 days, one lane per network. */
export function CalendarZone({ view, note }: { view?: OverviewView; note: string | null }) {
  return (
    <Panel title="Next 7 days" data-testid="overview-calendar">
      {view === undefined ? (
        <PostsUnavailable note={note} />
      ) : (
        <LaneCalendar
          label="Next 7 days, one row per network"
          startDay={view.calendar.startDay}
          dayCount={7}
          lanes={view.calendar.lanes}
          entries={view.calendar.entries}
        />
      )}
    </Panel>
  );
}

/** RDS-31 (4): failures of the last 7 days (date, network, "Failed, HTTP n"). */
export function FailuresZone({ view, note }: { view?: OverviewView; note: string | null }) {
  return (
    <Panel title="Failures, last 7 days" data-testid="overview-failures">
      {view === undefined ? (
        <PostsUnavailable note={note} />
      ) : view.failures.length === 0 ? (
        <p className="text-sm">No failures in the last 7 days.</p>
      ) : (
        <ul className="flex flex-col">
          {view.failures.map((f) => (
            <li
              key={f.key}
              className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border py-2 text-sm last:border-b-0"
            >
              <span className="w-24 shrink-0 tabular-nums">{f.date}</span>
              <span className="w-24 shrink-0 font-medium">{f.name}</span>
              <StatusWord tone="danger" word={f.text} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** RDS-31 (6): empty state only; the numbers come with a later issue (never estimates). */
export function PerformanceZone() {
  return (
    <Panel
      title="Performance"
      hasData={false}
      emptyMessage="No numbers yet. Views, shares, saves and watch time will come from YouTube, Instagram and TikTok once the import is built."
      data-testid="overview-performance"
    />
  );
}

/** One string, so the server HTML has no comment nodes inside the sentence. */
function unknownSentence(n: number): string {
  return `${n} network ${n === 1 ? "post has" : "posts have"} an unknown status and ${n === 1 ? "is" : "are"} not counted.`;
}
