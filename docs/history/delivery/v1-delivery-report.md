# CareerOS v1 — delivery report

> Snapshot as of 2026-12-01. Facts are taken from the merged commits on `main` (up to `fa2e2a2`, 2026-11-29) and the product owner's checks of the store and production on 2026-12-01.

Status: **final**, for the product owner's approval. v1 is delivered except the posts pipeline (section 5). Period: 2026-11-17 → 2026-12-01. Plan: [v1 discovery](../../../specs/v1/00-discovery.md) (decisions D1–D26, gate 5 issue list #175–#191).

## 1. What was delivered

- **Chrome extension, three store releases**, all live in the Chrome Web Store:
  - **0.3.0** — time per LeetCode problem, from the address only (#179, #180, release #182 in #226). Off by default. The popup shows the current problem and its time today. The site-limit error shows the number sent by the server. New icons with the new logo (#230).
  - **0.3.1** — NeetCode as well (NC-a..e, #237–#241). A problem is the pair site + slug, and the setting is called **Track coding problems**.
  - **0.4.0** — problem sites the user adds from one example address (#245 → #285 database, #286 extension, #287 dashboard, #288 store text; PRs #289, #290, #293, #296). Rules are data read by a fixed matcher, with no content scripts and no host permissions ([ADR-0015](../../adr/0015-user-problem-rules.md)). The permissions are the same as in 0.2.3.
  - Production has `EXTENSION_STORE_VERSION=0.4.0`, and the privacy page shows "Problem sites you add".
- **Dashboard** ([web](../../architecture/web.md)):
  - The coding problems card, per site (PRB-11).
  - The Settings switch, with the keep or delete history dialog (PRB-16).
  - The one-time announcement card.
  - The **Problem sites** card: paste an example address, see a preview, read a personal-data warning and confirm (PSR-12..14, PSR-25).
  - The limit errors show the number from the server.
  - Privacy page and landing copy for each release.
  - The new logo (#211, #227).
  - Every feature that needs a newer extension stays hidden until the store has that version (`EXTENSION_FEATURES` + `EXTENSION_STORE_VERSION`, ENV-05c, PRB-23, #242/#244).
- **Database:** six new migrations: entitlements, ingest v2, admins, problem domains, drop of `get_problem_totals` (the contract step) and problem rules. They are tested by five new pgTAP files (`100`–`140`); the tests of the drop migration live in `110` and `130`.
- **Entitlements foundation** ([ENT](../../../specs/v1/02-entitlements.md), [ADR-0012](../../adr/0012-entitlements.md)):
  - A `plans` table owned by the server, with one `free` row.
  - The site limit (12) and the problem-site limit (5) are read from it.
  - A compatible error contract that carries the limit and the plan.
  - No paid plan.
- **`/admin`** ([ADM](../../../specs/v1/03-admin.md), [ADR-0013](../../adr/0013-admin-access.md)): a page for the admin only, with these panels: sessions, cost, reviews, v1 progress, docs map, diagram, visual overview and posts (#213, #214, #231, #252, #297). The session ledger is in a private repository and is read on the server. Token and cost figures are shown only on [/admin](https://careeros-taupe.vercel.app/admin), never in this repository.
- **Marketing documents** in `docs/marketing/`, approved by specialist review agents (#198):
  - brand profile, persona, voice, platform study, content pillars, video formats, goals and KPIs (#185–#191);
  - the week-1 launch kit (#246);
  - the coding-problems wording (#258);
  - Instagram Reels from week 1 (#261).
- **Posts pipeline** ([PST](../../../specs/v1/04-posts-pipeline.md), [ADR-0014](../../adr/0014-posts-pipeline.md)), **not finished**:
  - Done: the spec and the ADR (#263, accepted), the API spike (#266) and the video render scripts with videos 1–4 (#275, #277, #292, #295).
  - Merged code: the record schemas and validator (#272) and the scheduler and publishers (#280, #281, #282).
  - Issues **#267–#271 (PST-b..g) are still open**. #267 and #268 have merged PRs. No merged PR references #269–#271. This work belongs to the posts session.
- **Engineering items (D26):** CodeQL (#235), and every spec ID now has a test or an allow-list reason (#236).

## 2. Specs and ADRs of v1

| Doc | Status on 2026-12-01 |
|---|---|
| [00 Discovery](../../../specs/v1/00-discovery.md) | Approved 2026-11-17. The paid track moved to v2 (product owner, 2026-12-01) |
| [01 Problems (`PRB`)](../../../specs/v1/01-problems.md) | Approved; implemented and released in 0.3.0–0.4.0 |
| [02 Entitlements (`ENT`)](../../../specs/v1/02-entitlements.md) | Approved; implemented |
| [03 Admin (`ADM`)](../../../specs/v1/03-admin.md) | Accepted (#209); implemented |
| [04 Posts pipeline (`PST`)](../../../specs/v1/04-posts-pipeline.md) | Accepted (#264); in progress (#267–#271 open) |
| [05 Problem sites (`PSR`)](../../../specs/v1/05-problem-sites.md) | Approved (#245); released in 0.4.0. The tombstone amendment of #285 was approved by the product owner on 2026-12-01 |
| [ADR-0011](../../adr/0011-ingest-v2.md) ingest v2 | Accepted |
| [ADR-0012](../../adr/0012-entitlements.md) entitlements | Accepted 2026-12-01, after a check against the merged migration |
| [ADR-0013](../../adr/0013-admin-access.md) admin access | Accepted |
| [ADR-0014](../../adr/0014-posts-pipeline.md) posts pipeline | Accepted |
| [ADR-0015](../../adr/0015-user-problem-rules.md) user problem rules | Accepted |

v0 specs changed by v1 carry dated `Amended` lines (TRK, SYNC, DATA, EXT-UI, DASH, SEC, ENV, STORE).

## 3. How it was built

- **Reviews by risk** ([agents.md](../../process/agents.md) §2):
  - Migrations and the ingest path got an Opus deep review (entitlements, ingest v2, NeetCode, problem rules).
  - Normal code got a Sonnet review.
  - Marketing documents and user-facing copy were approved by specialist review agents (#198, #239).
  - Docs-only changes got CI and the tech lead's check.
  - The product owner approved every code merge.
- **Expand → deploy → contract** ([release.md](../../process/release.md)) was used for each database change. Example: NeetCode widened the domain check first, the dashboard moved to `get_problem_totals_v2`, 0.3.1 shipped, and only then was the old function dropped (#241). Released extensions 0.2.3, 0.3.0 and 0.3.1 kept syncing, and fixtures test this.
- **Escaped defects, and the check added for each** (agents.md §4.3):
  - The production migration for #201 stopped because the Supabase CLI version in `migrate.yml` drifted from `package.json`. Nothing was applied. **Check:** a parity test of the CLI pin (#207).
  - The dashboard could show problem tracking before 0.3.0 was in the store. **Fix and check:** the general extension feature gate, with a build check for an invalid version (#242, #244; ENV-05c, PRB-23).
  - Landing CTA buttons and the header broke on phones (#224). **Check:** TEST-01 now covers iPhone 17 widths, wide text and animations (#228). Coverage was also extended to the problems card and dialog (#222) and to `/admin` (#251).
  - Problem sites:
    - The backup → restore round trip now covers `problem_rules` and checks its row count. A restore can load history kept with **Remove and keep history** (PR #289).
    - Parity tests keep the id rules of the parser, the extension and the database equal: pattern, `PROBLEM_ID_MAX` and the built-in rules (PR #289, PR #290).
- **Process changes in v1:**
  - The session ledger and the "Skills used" rule (#212, #252).
  - Specialist approval of copy (#239).
  - Posts pipeline rules (agents.md §7).

## 4. Known limitations

- **Restore over a lowered rule cap fails.** `plans` is not in the backup (it comes from the migrations). If a later migration lowers `max_problem_rules` below an account's stored rules, restoring that account's rules hits the cap, like DATA-01 for tracked sites.
- **Rolling back 0.4.0** must use 0.4.x code with user rules turned off (or a tolerant `focusedProblem`), with a higher version number. Plain 0.3.1 code would reset the engine state on a stored id it does not accept, and lose the open interval's time ([PSR §6](../../../specs/v1/05-problem-sites.md)).
- **No instant refresh of the site list:** the extension follows dashboard changes within its 5-minute refresh (D20). The instant refresh was dropped, and #78 stays parked (D26).
- **Gradual Chrome rollout:** after a store update, some users stay on the older version for hours or days. The dashboard gate follows the store version, not each install.
- **The problem name is built from the address** (PRB-12), not from the site's real title. The popup's problem time is for this device only (SYNC-12).
- **No paid plan:** only `free` exists. The landing page still says "There's no paid plan", which is correct.

## 5. What moves to v2

- **The paid track** (D23 and the open point, moved by the product owner on 2026-12-01): the paid feature, the price, the merchant of record, and the landing and privacy-page changes. It needs usage data first. It plugs in as described in ENT-12 and ADR-0012.
- The other v2 candidates in the [roadmap](../../roadmap.md) (for example attempts history). None is authorized until gate 5.
- Backlog that is not v1 work (product owner, 2026-12-01): #254, #255, #256, #160.
- The posts pipeline issues #267–#271 are carried open. When the product owner approves this report, they decide whether these issues stay v1 work, so that v1 closes when they close, or move to v2, so that v1 closes now.

Per `AGENTS.md`, no new iteration starts until the product owner approves this report.
