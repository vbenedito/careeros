# Specifications

CareerOS follows **Specification-Driven Development (SDD)**: a behavior is specified and approved here before it is implemented.

## Status

| Version | Status | Approved |
|---|---|---|
| v0 | **Approved** | 2026-11-04 |
| Landing page (`LAND`) | **Approved** | 2026-11-11 |
| Chrome Web Store (`STORE`) | **Approved** | 2026-11-11 |
| v1 (`PRB`, `ENT`, `ADM`, `PST`, `PSR`, v0 amendments) | **Approved**; delivered except the posts pipeline issues still open ([report](../docs/history/delivery/v1-delivery-report.md)) | 2026-11-17 (gate 5); ADM, PST and PSR on their own dates |
| Redesign (`RDS`: landing, dashboard, admin) | **Approved**; amends ADM-04, ADM-08, PST-26, PST-37, LAND-03, LAND-06 | 2026-12-08 |
| v2 (AI mentor: diagnosis, AI review) | **Planning**: discovery record and issue list approved (gate 5); v2.0 spec (`DGN`) **proposed**, waits for v2.0 gate 5 (#318) | 2026-12-07 (discovery) |

Amended 2026-11-11 (#131): landing and store specs added to the status table and index.

Amended 2026-11-17 (#176): v1 row and v1 specification set (proposed).

Amended 2026-12-01 (#301): v1 row and set marked approved; statuses per spec in the v1 table; link to the v1 delivery report.

Amended 2026-12-07 (#314): v2 row and v2 set (discovery record only, approved with the gate 5 issue list).

Amended 2026-12-07 (#318): v2.0 diagnosis spec (`DGN`, proposed) added to the v2 set; it amends PRB-19 (note in 05-problem-sites), SEC, DATA and DASH.

Amended 2026-12-08 (#338): redesign spec (`RDS`) added to the status table and index.

Future ideas live in [`docs/roadmap.md`](../docs/roadmap.md). They are **not** specifications and do not authorize work: only the specs listed here do.

## v0 specification set

| # | Spec | Prefix |
|---|---|---|
| 00 | [Product scope](v0/00-product.md) | `PRD` |
| 01 | [Tracking engine](v0/01-tracking.md) | `TRK` |
| 02 | [Authentication](v0/02-auth.md) | `AUTH` |
| 03 | [Synchronization](v0/03-sync.md) | `SYNC` |
| 04 | [Data model & database](v0/04-data-model.md) | `DATA` |
| 05 | [Extension UI](v0/05-extension-ui.md) | `EXT-UI` |
| 06 | [Web dashboard](v0/06-dashboard.md) | `DASH` |
| 07 | [Security & privacy](v0/07-security-privacy.md) | `SEC` |
| 08 | [Testing strategy](v0/08-testing.md) | `TEST` |
| 09 | [Environments, tooling & CI](v0/09-environments.md) | `ENV` |

## v1 specification set

Approved (gate 5, 2026-11-17). The v1 specs add to v0; the v0 specs they change carry an `Amended 2026-11-17 (#176)` line (TRK, SYNC, DATA, EXT-UI, DASH, SEC, ENV).

| # | Spec | Prefix |
|---|---|---|
| 00 | [Discovery record](v1/00-discovery.md) (decisions D1–D26; not a spec) | — |
| 01 | [LeetCode time per problem](v1/01-problems.md) (approved; LeetCode and NeetCode) | `PRB` |
| 02 | [Entitlements (plans and limits)](v1/02-entitlements.md) (approved) | `ENT` |
| 03 | [Internal admin dashboard](v1/03-admin.md) (accepted, #209) | `ADM` |
| 04 | [Automated social posts pipeline](v1/04-posts-pipeline.md) (accepted, #264) | `PST` |
| 05 | [Problem sites by example URL](v1/05-problem-sites.md) (approved, #245) | `PSR` |

## v2 specification set

Planning only. Nothing here authorizes work until gate 5. The design record [01-design](v2/01-design.md) (#315) is an input, not a spec; its file number is shared with the diagnosis spec.

| # | Spec | Prefix |
|---|---|---|
| 00 | [Discovery record](v2/00-discovery.md) (decisions D1–D33; not a spec; approved) | — |
| 01 | [Diagnosis (v2.0)](v2/01-diagnosis.md) (proposed, #318) | `DGN` |

## Later specifications

| Spec | Prefix |
|---|---|
| [Landing page](landing/00-landing.md) | `LAND` |
| [Chrome Web Store publication](store/00-chrome-web-store.md) | `STORE` |
| [Redesign: landing, dashboard, admin](redesign/00-redesign.md) (approved, #338) | `RDS` |

## Conventions

- Every requirement has a stable ID (e.g. `TRK-07`). Issues, PRs, tests and ADRs reference these IDs.
- Requirement keywords: **MUST**, **SHOULD**, **MAY** (RFC 2119 meaning).
- Acceptance criteria are written as testable statements (`Given / When / Then` where useful).
- Constants live in one table per spec and are mirrored in `packages/shared` code; the spec is the source of truth.
- A change that contradicts an approved spec requires a spec update **first**, approved by the product owner when it changes behavior or scope.
- Architectural decisions with trade-offs are recorded in [`docs/adr/`](../docs/adr/).
