import type { ComponentProps, ReactNode } from "react";
import { buildPanelState } from "@/lib/ui/panel";
import { cn } from "@/lib/utils";

/**
 * RDS-05 panel: a title, a body, an empty state and an error state. A panel has a 1 px
 * `--border` and no shadow (RDS-03). The error shows the HTTP status only. The title is an `h2`
 * unless `headingLevel` says the panel sits deeper in the page outline.
 */
export function Panel({
  title,
  children,
  hasData = true,
  emptyMessage = "Nothing here yet.",
  errorStatus,
  headingLevel = 2,
  className,
  ...props
}: {
  title: string;
  children?: ReactNode;
  hasData?: boolean;
  emptyMessage?: string;
  errorStatus?: number;
  /** 2 (default) or 3, so the heading never skips a level. */
  headingLevel?: 2 | 3;
} & Omit<ComponentProps<"section">, "title" | "children">) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const state = buildPanelState({ errorStatus, hasData, emptyMessage });
  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-border bg-card p-5 text-card-foreground",
        className,
      )}
      {...props}
    >
      <Heading className="text-base font-semibold">{title}</Heading>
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
