import type { ReactNode } from "react";
import { buildPanelState } from "@/lib/ui/panel";
import { cn } from "@/lib/utils";

/**
 * RDS-05 panel: a title, a body, an empty state and an error state. A panel has a 1 px
 * `--border` and no shadow (RDS-03). The error shows the HTTP status only.
 */
export function Panel({
  title,
  children,
  hasData = true,
  emptyMessage = "Nothing here yet.",
  errorStatus,
  className,
}: {
  title: string;
  children?: ReactNode;
  hasData?: boolean;
  emptyMessage?: string;
  errorStatus?: number;
  className?: string;
}) {
  const state = buildPanelState({ errorStatus, hasData, emptyMessage });
  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-border bg-card p-5 text-card-foreground",
        className,
      )}
    >
      <h2 className="text-base font-semibold">{title}</h2>
      {state.kind === "ready" ? (
        children
      ) : state.kind === "empty" ? (
        <p className="text-sm text-muted-foreground">{state.message}</p>
      ) : (
        <p role="alert" className="text-sm text-foreground">
          {state.message}
        </p>
      )}
    </section>
  );
}
