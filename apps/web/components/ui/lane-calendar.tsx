import { buildLaneCalendar, type Lane, type LaneEntry } from "@/lib/ui/lane-calendar";
import { cn } from "@/lib/utils";
import { StatusWord } from "./status-word";

/**
 * RDS-05 lane calendar: one row per network, one column per day. Wide, so it scrolls inside its
 * own box (RDS-06). A day with no record is said in words under the grid.
 */
export function LaneCalendar({
  startDay,
  dayCount = 7,
  lanes,
  entries,
  nouns,
  label,
  className,
}: {
  startDay: string;
  dayCount?: number;
  lanes: readonly Lane[];
  entries: readonly LaneEntry[];
  nouns?: { item: string; lane: string };
  label: string;
  className?: string;
}) {
  const view = buildLaneCalendar(startDay, dayCount, lanes, entries, nouns);
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table aria-label={label} className="w-full min-w-[40rem] border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className="p-2 text-left font-medium text-muted-foreground">
                <span className="sr-only">{laneHeader(nouns?.lane)}</span>
              </th>
              {view.days.map((d) => (
                <th
                  key={d.day}
                  scope="col"
                  className="p-2 text-left font-medium tabular-nums text-muted-foreground"
                >
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.lanes.map((lane) => (
              <tr key={lane.id} className="border-t border-border">
                <th scope="row" className="p-2 text-left font-medium">
                  {lane.label}
                </th>
                {lane.cells.map((cell) => (
                  <td key={cell.day} className="p-2 align-top" aria-label={cell.label}>
                    {cell.entry ? (
                      <div className="flex flex-col gap-0.5">
                        {cell.entry.time ? (
                          <span className="tabular-nums text-muted-foreground">
                            {cell.entry.time}
                          </span>
                        ) : null}
                        <StatusWord tone={cell.entry.status.tone} word={cell.entry.status.word} />
                      </div>
                    ) : (
                      <span aria-hidden="true" className="text-muted-foreground">
                        –
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view.emptyDayNotes.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
          {view.emptyDayNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function laneHeader(lane: string | undefined): string {
  const word = lane ?? "network";
  return word.charAt(0).toUpperCase() + word.slice(1);
}
