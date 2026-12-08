import { AdminShell } from "@/app/admin/admin-shell";
import { ProgressPanel } from "@/app/admin/progress-panel";
import { ReviewsPanel } from "@/app/admin/reviews-panel";
import { SessionsPanel } from "@/app/admin/sessions-panel";
import { SkillsPanel } from "@/app/admin/skills-panel";
import { unavailableNote } from "@/app/admin/unavailable-note";
import { requireAdmin } from "@/lib/admin/guard";
import { loadLedger } from "@/lib/admin/ledger";
import { buildProgress, mergeStates } from "@/lib/admin/progress-view";
import { loadRepo } from "@/lib/admin/repo";
import { buildReviewRows } from "@/lib/admin/reviews-view";
import { buildSessionRows } from "@/lib/admin/sessions-view";
import { buildSkills } from "@/lib/admin/skills-view";

/** RDS-30: Progress (ADM-12), Reviews (ADM-11), Sessions (ADM-09) and Skills (ADM-19). Reads the ledger and the repository only. */
export default async function AdminEngineeringPage() {
  await requireAdmin();
  const [ledger, repo] = await Promise.all([loadLedger(), loadRepo()]);
  const ledgerNote = ledger.status === "ok" ? null : unavailableNote(ledger);
  const repoNote = repo.status === "ok" ? null : unavailableNote(repo);
  return (
    <AdminShell title="Admin engineering">
      {repo.status === "ok" ? (
        <ProgressPanel
          view={buildProgress(repo.issues, repo.prs, repo.checks)}
          checksUnknown={repo.checksUnknown}
        />
      ) : (
        <ProgressPanel unavailableNote={repoNote} />
      )}
      {ledger.status === "ok" ? (
        <SkillsPanel view={buildSkills(ledger.sessions)} />
      ) : (
        <SkillsPanel unavailableNote={ledgerNote} />
      )}
      {ledger.status === "ok" ? (
        <ReviewsPanel
          rows={buildReviewRows(
            ledger.sessions,
            repo.status === "ok" ? mergeStates(repo.prs) : null,
          )}
          {...(repo.status === "ok" ? {} : { githubNote: repoNote })}
        />
      ) : (
        <ReviewsPanel unavailableNote={ledgerNote} />
      )}
      {ledger.status === "ok" ? (
        <SessionsPanel rows={buildSessionRows(ledger.sessions)} invalid={ledger.invalid} />
      ) : (
        <SessionsPanel unavailableNote={ledgerNote} />
      )}
    </AdminShell>
  );
}
