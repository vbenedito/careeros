import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { Unavailable } from "./panel-parts";

vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "system", setTheme: () => {} }) }));

import { AdminShell } from "./admin-shell";

describe("RDS-32 server HTML keeps sentences whole", () => {
  it("RDS-32 renderToString (not static markup) has the exact freshness sentence, no comment node inside", () => {
    const markup = renderToString(
      <SidebarProvider>
        <AdminShell title="Admin overview">x</AdminShell>
      </SidebarProvider>,
    );
    expect(markup).toContain("GitHub data is up to 10 minutes old.");
  });

  it("ADM-08 renderToString has the exact 'unavailable' sentence the integration tests match", () => {
    expect(renderToString(<Unavailable what="Posts" note="HTTP 502" />)).toContain(
      "Posts unavailable (HTTP 502)",
    );
  });
});
