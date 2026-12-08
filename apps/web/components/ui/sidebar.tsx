"use client";

/**
 * The navigation drawer below `RDS_RAIL_MIN` (1024 px; RDS-20, DASH-02). From that width the
 * page shows the side rail instead (`SideRail`), so the trigger and the drawer are hidden there.
 * The menu button sits in the top bar and opens a `Sheet` with the same links as the rail.
 */
import { PanelLeft } from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Sheet, SheetContent, SheetTitle } from "./sheet";

/** `RDS_RAIL_MIN`: the drawer closes by itself when the window grows past it. */
const RAIL_QUERY = "(min-width: 1024px)";

interface DrawerState {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
}

const SidebarContext = createContext<DrawerState | null>(null);

export function useSidebar(): DrawerState {
  const value = useContext(SidebarContext);
  if (!value) throw new Error("useSidebar must be used inside SidebarProvider");
  return value;
}

export function SidebarProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((v) => !v), []);

  useEffect(() => {
    const media = window.matchMedia(RAIL_QUERY);
    const sync = () => {
      if (media.matches) setOpen(false);
    };
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const value = useMemo(() => ({ open, setOpen, toggle }), [open, toggle]);
  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>;
}

/** The drawer (a dialog named `label`) with the navigation inside. */
export function Sidebar({ children, label }: { children: ReactNode; label: string }) {
  const { open, setOpen } = useSidebar();
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        id="mobile-sidebar"
        aria-describedby={undefined}
        className="lg:hidden"
        overlayClassName="lg:hidden"
      >
        <SheetTitle className="sr-only">{label}</SheetTitle>
        <div className="flex h-full flex-col bg-card">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

/** The menu button of the top bar: visible below the rail breakpoint only. */
export function SidebarTrigger({ className }: { className?: string }) {
  const { toggle, open } = useSidebar();
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("lg:hidden", className)}
      onClick={toggle}
      aria-label="Open menu"
      aria-expanded={open}
      aria-controls="mobile-sidebar"
    >
      <PanelLeft />
    </Button>
  );
}

export function SidebarSection({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1 p-2", className)} {...props} />;
}

/** A link of the drawer: at least 44 px tall (RDS-06). Plain `<a>`: full loads (SEC-15). */
export function SidebarItem(props: {
  href: string;
  label: string;
  icon: ReactNode;
  active?: boolean;
}) {
  return (
    <a
      href={props.href}
      aria-current={props.active ? "page" : undefined}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-md px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
        props.active && "bg-muted font-semibold text-foreground",
      )}
    >
      {props.icon}
      <span className="truncate">{props.label}</span>
    </a>
  );
}
