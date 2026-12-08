import { Panel } from "@/components/ui/panel";
import type { PlatformSlice } from "@/lib/dashboard/platforms";

/**
 * DASH-09, RDS-23: time per site for the selected period (top 5 + Other), as a list with a bar,
 * the duration and the whole percentage per row. The list is the text equivalent: the bar only
 * repeats it. Slice colours are `--chart-1..6` (3:1 against the card, DASH-09).
 */
export function SiteTime({
  slices,
  className,
}: {
  slices: PlatformSlice[];
  className?: string | undefined;
}) {
  return (
    <Panel
      title="Time by site"
      hasData={slices.length > 0}
      emptyMessage="No study time in this period yet."
      className={className}
      data-testid="site-time"
    >
      <ul className="flex flex-col gap-4 text-sm" data-testid="platform-legend">
        {slices.map((s) => (
          <li key={s.name} className="flex flex-col gap-1.5" data-percent={s.percent}>
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate" title={s.name}>
                {s.name}
              </span>
              <span className="tabular-nums text-muted-foreground">{s.duration}</span>
              <span className="w-10 text-right tabular-nums">{s.percent}%</span>
            </span>
            <span aria-hidden="true" className="block h-2 rounded-full bg-muted">
              <span
                className="block h-2 rounded-full"
                style={{ width: `${s.percent}%`, backgroundColor: s.color }}
              />
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
