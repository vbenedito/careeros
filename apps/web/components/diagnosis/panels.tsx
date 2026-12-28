/** The blocks of the Diagnosis page that only show the view-model (DASH-19). */
import { BigStat } from "@/components/ui/big-stat";
import { Panel } from "@/components/ui/panel";
import type { MetricView, NoteView, ProfileView, SetupView } from "@/lib/diagnosis/view";
import { SETTINGS_GOAL_HREF } from "@/lib/diagnosis/view";
import { buildStat } from "@/lib/ui/stat";

/** Links to Settings are plain `<a>`: full loads (SEC-15). At least 44 px tall on touch screens. */
function TextLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      className="inline-flex touch:min-h-11 items-center self-start text-sm font-medium text-primary underline underline-offset-4"
    >
      {children}
    </a>
  );
}

export function SetupPanel({ setup }: { setup: SetupView }) {
  return (
    <Panel title={setup.title}>
      {setup.lines.map((line) => (
        <p key={line} className="text-sm">
          {line}
        </p>
      ))}
      <TextLink href={setup.href}>{setup.linkLabel}</TextLink>
    </Panel>
  );
}

/** DGN-25: the difficulty counts and when the profile was imported. */
export function ProfileStrip({ profile }: { profile: ProfileView }) {
  return (
    <section
      aria-label="Solved problems"
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5 text-card-foreground"
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
        {profile.cells.map((cell) => (
          <BigStat
            key={cell.id}
            stat={buildStat(cell)}
            primary={cell.id === "all"}
            valueTestId={`solved-${cell.id}`}
          />
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">{profile.note}</p>
    </section>
  );
}

/** DGN-51..55: the four metrics and what they do not say. */
export function MetricsPanel({ metrics, goalText }: { metrics: MetricView[]; goalText: string }) {
  return (
    <Panel title="What makes you strong in DSA">
      <dl className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {metrics.map((metric) => (
          <div key={metric.id} className="flex flex-col gap-1" data-testid={`metric-${metric.id}`}>
            <dt className="text-sm text-muted-foreground">{metric.name}</dt>
            <dd className="text-base font-semibold tabular-nums">{metric.value}</dd>
            <dd className="text-sm text-muted-foreground">{metric.meaning}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
        <p>Not measured: speed, how well you explain a solution, and whether you had help.</p>
        <p>The topics and targets are CareerOS's own guide, not an official rule.</p>
        <p>{goalText}</p>
        <TextLink href={SETTINGS_GOAL_HREF}>Change your goal</TextLink>
      </div>
    </Panel>
  );
}

export function TopicNotes({ notes }: { notes: NoteView[] }) {
  return (
    <div className="flex flex-col gap-1 text-sm text-muted-foreground">
      {notes.map((note) => (
        <div key={note.id} className="flex flex-col" data-testid={`note-${note.id}`}>
          <p>{note.text}</p>
          {note.link ? <TextLink href={note.link.href}>{note.link.label}</TextLink> : null}
        </div>
      ))}
    </div>
  );
}
