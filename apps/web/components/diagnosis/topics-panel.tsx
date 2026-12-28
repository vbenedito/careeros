/**
 * The topic table (DGN-21..27, DGN-48). A real table; below `md` each row wraps to two columns.
 * Changing the display of table elements drops their semantics in some browsers, so the roles are
 * written out.
 */
import { Panel } from "@/components/ui/panel";
import { StatusWord } from "@/components/ui/status-word";
import type { NoteView, TopicRowView } from "@/lib/diagnosis/view";
import { TopicNotes } from "./panels";

const HEADERS = ["Topic", "Solved", "Practiced", "Status", "Last practiced"] as const;
const CELL = "block min-w-0 break-words md:table-cell md:py-2 md:pr-3 md:align-top";

/** Below `md` the header row is hidden, so a value that needs its column name shows it. */
function Label({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="block text-xs text-muted-foreground md:hidden">
      {children}
    </span>
  );
}

export function TopicsPanel({ rows, notes }: { rows: TopicRowView[]; notes: NoteView[] }) {
  return (
    <Panel title="Topics">
      {/* biome-ignore-start lint/a11y/noRedundantRoles: the roles survive the display change */}
      <table role="table" className="block w-full text-left text-sm md:table">
        <caption className="sr-only">
          Topics: solved against target, practiced, status and last practiced
        </caption>
        <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
          <tr role="row" className="md:table-row">
            {HEADERS.map((header) => (
              <th
                key={header}
                role="columnheader"
                scope="col"
                className="pr-3 pb-2 text-xs font-medium text-muted-foreground"
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block md:table-row-group">
          {rows.map((row) => (
            <tr
              key={row.slug}
              role="row"
              data-testid={`topic-${row.slug}`}
              className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border py-3 md:table-row md:py-0"
            >
              <th role="rowheader" scope="row" className={`${CELL} text-left font-medium`}>
                {row.name}
              </th>
              <td role="cell" className={`${CELL} tabular-nums`}>
                {row.solved.text ?? (
                  <>
                    <Label>Solved</Label>
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">{row.solved.label}</span>
                  </>
                )}
              </td>
              <td role="cell" className={`${CELL} tabular-nums`}>
                <Label>Practiced</Label>
                {row.practiced.text ?? (
                  <>
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">{row.practiced.label}</span>
                  </>
                )}
              </td>
              <td role="cell" className={CELL}>
                <Label>Status</Label>
                {row.status.tone ? (
                  <StatusWord tone={row.status.tone} word={row.status.word} />
                ) : (
                  <span className="inline-block rounded-md border border-dashed border-muted-foreground px-1.5 py-0.5 text-xs">
                    {row.status.word}
                  </span>
                )}
              </td>
              <td role="cell" className={`${CELL} col-span-2 tabular-nums`}>
                <Label>Last practiced</Label>
                {row.last}
                {row.staleNote ? (
                  <span className="block text-xs text-muted-foreground">{row.staleNote}</span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* biome-ignore-end lint/a11y/noRedundantRoles: the roles survive the display change */}
      <TopicNotes notes={notes} />
    </Panel>
  );
}
