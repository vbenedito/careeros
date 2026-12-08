import type { ComponentProps } from "react";
import type { StatView } from "@/lib/ui/stat";
import { cn } from "@/lib/utils";

/** RDS-05 big-number stat: label, value, optional sub-line. `primary` marks the one figure that matters (RDS-01). */
export function BigStat({
  stat,
  primary = false,
  className,
  ...props
}: { stat: StatView; primary?: boolean } & ComponentProps<"div">) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)} {...props}>
      <dt className="text-sm text-muted-foreground">{stat.label}</dt>
      <dd
        className={cn(
          "text-3xl font-semibold tabular-nums",
          primary ? "text-primary" : "text-foreground",
        )}
      >
        {stat.value}
      </dd>
      {stat.subline ? (
        <dd className="text-xs tabular-nums text-muted-foreground">{stat.subline}</dd>
      ) : null}
    </div>
  );
}
