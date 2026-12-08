import { formatDuration } from "@careeros/shared";
import { monthDay, weekdayShort } from "@/lib/ui/dates";
import { buildHeatmap, HEAT_CLASS, type HeatmapDay } from "@/lib/ui/heatmap";
import { cn } from "@/lib/utils";

/**
 * RDS-05, RDS-24 heatmap: days as squares (weeks as columns, Monday first, today last), a
 * "Less ... More" legend, an accessible name per square, and the numbers as a table under
 * "Details" (RDS-07).
 */
export function Heatmap({
  today,
  totals,
  className,
}: {
  today: string;
  totals: readonly HeatmapDay[];
  className?: string;
}) {
  const view = buildHeatmap(today, totals);
  return (
    <figure className={cn("flex flex-col gap-3", className)}>
      <div className="overflow-x-auto">
        <ul className="flex w-max gap-1" aria-label="Study calendar">
          {view.weeks.map((week) => (
            <li
              key={(week.find((c) => c !== null) as { day: string }).day}
              className="flex list-none flex-col gap-1"
            >
              {week.map((cell, i) =>
                cell ? (
                  <span
                    key={cell.day}
                    role="img"
                    aria-label={cell.label}
                    title={cell.label}
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard user can step over the days and hear each name (RDS-24)
                    tabIndex={0}
                    className={cn(
                      "size-4 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring sm:size-5",
                      HEAT_CLASS[cell.level],
                    )}
                  />
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a fixed padding slot has no identity
                  <span key={`pad-${i}`} aria-hidden="true" className="size-4 sm:size-5" />
                ),
              )}
            </li>
          ))}
        </ul>
      </div>
      <figcaption className="flex flex-col gap-2 text-xs text-muted-foreground">
        <span>{view.caption}</span>
        <span className="flex items-center gap-1.5" aria-hidden="true">
          <span>{view.legend.less}</span>
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <span key={level} className={cn("size-3 rounded-sm", HEAT_CLASS[level])} />
          ))}
          <span>{view.legend.more}</span>
        </span>
      </figcaption>
      <details className="text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-muted-foreground">
          Details
        </summary>
        <p className="text-muted-foreground">{view.summary}</p>
        {view.details.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="mt-2 w-full text-left">
              <thead>
                <tr>
                  <th scope="col" className="py-1 pr-4 font-medium">
                    Day
                  </th>
                  <th scope="col" className="py-1 font-medium">
                    Study time
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.details.map((d) => (
                  <tr key={d.day} className="border-t border-border">
                    <td className="py-1 pr-4 tabular-nums">
                      <time dateTime={d.day}>{`${weekdayShort(d.day)}, ${monthDay(d.day)}`}</time>
                    </td>
                    <td className="py-1 tabular-nums">{formatDuration(d.seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </details>
    </figure>
  );
}
