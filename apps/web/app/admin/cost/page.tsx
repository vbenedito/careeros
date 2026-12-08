import { AdminShell } from "@/app/admin/admin-shell";
import { CostPanel } from "@/app/admin/cost-panel";
import { unavailableNote } from "@/app/admin/unavailable-note";
import { buildCostView } from "@/lib/admin/cost-view";
import { buildDailyCost } from "@/lib/admin/daily-view";
import { requireAdmin } from "@/lib/admin/guard";
import { loadLedger } from "@/lib/admin/ledger";

/** RDS-30: the Cost tab (ADM-10, ADM-10a). Reads the ledger only. */
export default async function AdminCostPage() {
  await requireAdmin();
  const ledger = await loadLedger();
  const now = new Date();
  return (
    <AdminShell title="Admin cost">
      {ledger.status === "ok" ? (
        <CostPanel
          daily={buildDailyCost(ledger.sessions, now)}
          view={buildCostView(ledger.sessions)}
        />
      ) : (
        <CostPanel unavailableNote={unavailableNote(ledger)} />
      )}
    </AdminShell>
  );
}
