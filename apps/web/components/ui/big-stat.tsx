"use client";

import type { ComponentProps } from "react";
import type { StatView } from "@/lib/ui/stat";
import { cn } from "@/lib/utils";
import { useCountUp } from "./use-count-up";

/** RDS-05 big-number stat (RDS-04: counts up when its number changes): label, value, optional sub-line. `primary` marks the one figure that matters (RDS-01). */
export function BigStat({
  stat,
  primary = false,
  valueTestId,
  className,
  ...props
}: { stat: StatView; primary?: boolean; valueTestId?: string } & ComponentProps<"div">) {
  const { text, animating } = useCountUp(stat.count, stat.value);
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)} {...props}>
      <dt className="text-sm text-muted-foreground">{stat.label}</dt>
      <dd
        data-testid={valueTestId}
        className={cn(
          // Words ("Not installed") get a smaller size so a half-width cell fits at 375 px.
          "min-w-0 break-words font-semibold tabular-nums",
          /\d/.test(stat.value) ? "text-3xl" : "text-xl",
          primary ? "text-primary" : "text-foreground",
        )}
      >
        {animating ? (
          <>
            {/* RDS-04: screen readers always get the final value; the moving digits are hidden. */}
            <span className="sr-only">{stat.value}</span>
            <span aria-hidden="true">{text}</span>
          </>
        ) : (
          stat.value
        )}
      </dd>
      {stat.subline ? (
        <dd className="break-words text-xs tabular-nums text-muted-foreground">{stat.subline}</dd>
      ) : null}
    </div>
  );
}
