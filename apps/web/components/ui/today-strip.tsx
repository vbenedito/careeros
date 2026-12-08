import { buildTodayStrip, type TodayStripInput } from "@/lib/ui/today-strip";
import { cn } from "@/lib/utils";
import { BigStat } from "./big-stat";

/**
 * RDS-05, RDS-21 Today strip. It stands out by size, not by shadow or effects (RDS-03): a
 * bordered panel with the stats side by side; two columns on a phone, one row from 768 px.
 */
export function TodayStrip({
  label = "Today",
  className,
  ...input
}: TodayStripInput & { label?: string; className?: string }) {
  const cells = buildTodayStrip(input);
  return (
    <section
      aria-label={label}
      className={cn("rounded-lg border border-border bg-card p-5 text-card-foreground", className)}
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {cells.map((cell) => (
          <BigStat
            key={cell.id}
            stat={cell}
            primary={cell.id === "today"}
            valueTestId={`card-${cell.id}-value`}
          />
        ))}
      </dl>
    </section>
  );
}
