"use client";

/**
 * RDS-21: the Today strip with the extension's status in this browser (DASH-13). Only the
 * browser can ask the extension, so this is a client component; the numbers come from the server.
 * When the extension is missing or not connected, a "Connect the extension" link follows (DASH-11).
 */
import { useExtensionStatus } from "@/components/app/extension-status";
import { Button } from "@/components/ui/button";
import { TodayStrip } from "@/components/ui/today-strip";
import { extensionStripView } from "@/lib/dashboard/extension-strip";

export function TodayStripLive({
  extensionId,
  userEmail,
  ...numbers
}: {
  extensionId: string;
  userEmail: string | null;
  todaySeconds: number;
  periodLabel: string;
  periodSeconds: number;
  problemsStudied: number | null;
}) {
  const state = useExtensionStatus(extensionId, userEmail);
  const view = extensionStripView(state.kind, state.kind === "connected" ? state.email : null);
  return (
    <div className="flex flex-col gap-2">
      <TodayStrip {...numbers} extension={view.status} extensionNote={view.note} />
      {view.canConnect ? (
        <p
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground"
          data-testid="extension-strip-note"
        >
          <span>Time is only tracked while the extension is connected in this browser.</span>
          <Button asChild variant="outline" size="sm" className="touch:h-11">
            <a href="/connect">Connect the extension</a>
          </Button>
        </p>
      ) : null}
    </div>
  );
}
