import { AdminShell } from "@/app/admin/admin-shell";
import { DiagramPanel } from "@/app/admin/diagram-panel";
import { DocsPanel } from "@/app/admin/docs-panel";
import { unavailableNote } from "@/app/admin/unavailable-note";
import { buildIssueDocs } from "@/lib/admin/docs-view";
import { requireAdmin } from "@/lib/admin/guard";
import { loadLedger } from "@/lib/admin/ledger";

/** RDS-30: the Docs tab (ADM-13) and the diagram (ADM-15). Reads the ledger only. */
export default async function AdminDocsPage() {
  await requireAdmin();
  const ledger = await loadLedger();
  return (
    <AdminShell title="Admin docs">
      {ledger.status === "ok" ? (
        <DocsPanel rows={buildIssueDocs(ledger.sessions)} />
      ) : (
        <DocsPanel unavailableNote={unavailableNote(ledger)} />
      )}
      <DiagramPanel />
    </AdminShell>
  );
}
