import type { ReactNode } from "react";
import { buildRailItems, type RailItemInput } from "@/lib/ui/rail";
import { cn } from "@/lib/utils";

export interface SideRailItem extends RailItemInput {
  icon: ReactNode;
}

/**
 * RDS-05 side rail: icon + label. The current item is marked by a bar, heavier text and
 * `aria-current`, not by colour alone. Plain `<a>` links: full loads, as SEC-15 requires. Shown from `RDS_RAIL_MIN` (1024 px); below it the
 * page uses a top bar (RDS-20), so the rail is hidden here.
 */
export function SideRail({
  label,
  items,
  pathname,
  header,
  footer,
  className,
}: {
  label: string;
  items: readonly SideRailItem[];
  pathname: string;
  /** Above the links (the logo). */
  header?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const rail = buildRailItems(items, pathname);
  return (
    <nav
      aria-label={label}
      className={cn(
        "hidden w-20 shrink-0 flex-col items-stretch gap-1 border-r border-border bg-card p-2 text-card-foreground lg:flex",
        className,
      )}
    >
      {header ? <div className="flex justify-center py-2">{header}</div> : null}
      <ul className="flex flex-col gap-1">
        {rail.map((item, i) => (
          <li key={item.href}>
            <a
              href={item.href}
              title={item.label}
              aria-current={item.ariaCurrent}
              className={cn(
                "relative flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-2 text-xs",
                item.active
                  ? "bg-muted font-semibold text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span aria-hidden="true" className="size-5 [&>svg]:size-5">
                {items[i]?.icon}
              </span>
              <span>{item.label}</span>
            </a>
          </li>
        ))}
      </ul>
      {footer ? <div className="mt-auto flex flex-col items-center gap-1">{footer}</div> : null}
    </nav>
  );
}
