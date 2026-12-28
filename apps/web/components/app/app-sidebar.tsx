"use client";

import { ChevronsUpDown, LayoutDashboard, LogOut, Settings, Target } from "lucide-react";
import { usePathname } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SideRail } from "@/components/ui/side-rail";
import { Sidebar, SidebarItem, SidebarSection } from "@/components/ui/sidebar";

const DASHBOARD = { href: "/dashboard", label: "Dashboard", icon: <LayoutDashboard /> };
const DIAGNOSIS_ITEM = { href: "/diagnosis", label: "Diagnosis", icon: <Target /> };
const SETTINGS = { href: "/settings", label: "Settings", icon: <Settings /> };

/**
 * RDS-20 (DASH-01, DASH-02, DGN-45): from 1024 px the icon rail with Dashboard, Diagnosis (when
 * released, DGN-56), Settings and the user menu; below it the same links in the drawer that the top
 * bar's menu button opens.
 */
export function AppSidebar({ email, diagnosis }: { email: string; diagnosis: boolean }) {
  const pathname = usePathname();
  const nav = diagnosis ? [DASHBOARD, DIAGNOSIS_ITEM, SETTINGS] : [DASHBOARD, SETTINGS];
  return (
    <>
      <SideRail
        label="Main navigation"
        pathname={pathname}
        items={nav}
        header={<Logo />}
        footer={<UserMenu email={email} variant="rail" />}
        className="sticky top-0 h-svh"
      />
      <Sidebar label="Main navigation">
        <SidebarSection className="h-14 flex-row items-center px-3">
          <Logo />
          <span className="font-semibold tracking-tight">
            Career<span className="text-primary">OS</span>
          </span>
        </SidebarSection>
        <nav aria-label="Pages" className="flex-1">
          <SidebarSection>
            {nav.map((item) => (
              <SidebarItem
                key={item.href}
                href={item.href}
                label={item.label}
                icon={item.icon}
                active={pathname === item.href || pathname.startsWith(`${item.href}/`)}
              />
            ))}
          </SidebarSection>
        </nav>
        <SidebarSection className="border-t border-border">
          <UserMenu email={email} variant="drawer" />
        </SidebarSection>
      </Sidebar>
    </>
  );
}

/** #225: the logo mark (direction C, small cut for 28 px); colours come from the brand tokens. */
export function Logo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 512 512" className="size-7 shrink-0">
      <rect width="512" height="512" rx="80" className="fill-brand" />
      <path
        d="M306.9 339.2A112 112 0 1 1 306.9 172.8"
        fill="none"
        className="stroke-brand-foreground"
        strokeWidth="84"
        strokeLinecap="round"
      />
      <circle cx="396" cy="256" r="58" className="fill-brand-foreground" />
    </svg>
  );
}

function UserMenu({ email, variant }: { email: string; variant: "rail" | "drawer" }) {
  const initial = email.charAt(0).toUpperCase() || "?";
  const avatar = (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
    >
      {initial}
    </span>
  );
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label="Account menu"
        title="Account"
        className={
          variant === "rail"
            ? "flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-muted"
            : "flex min-h-11 w-full items-center gap-3 rounded-md px-1.5 text-left text-sm hover:bg-muted"
        }
      >
        {avatar}
        {variant === "drawer" ? (
          <>
            <span className="flex-1 truncate" data-testid="user-email">
              {email}
            </span>
            <ChevronsUpDown className="size-4 text-muted-foreground" />
          </>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={variant === "rail" ? "right" : "top"}
        align={variant === "rail" ? "end" : "start"}
        className="w-56"
      >
        <DropdownMenuLabel className="truncate">{email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <form method="post" action="/auth/sign-out">
          {/* Keep the menu (and its form) mounted on select so the browser can submit it. */}
          <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
            <button type="submit" className="w-full">
              <LogOut /> Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
