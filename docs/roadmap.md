# Roadmap — candidate future iterations

Last updated: 2026-12-01 (#301).

> **Nothing on this page is authorized for implementation.** Each item becomes work only when the product owner requests it and approves its spec and issues (Gate 5). Order and content may change.

| Candidate | Idea | Architectural notes for later |
|---|---|---|
| v1 | **Delivered except the posts pipeline** ([report](history/delivery/v1-delivery-report.md)): time per coding problem on LeetCode, NeetCode and problem sites the user adds, in extensions 0.3.0–0.4.0; entitlements foundation; `/admin`; marketing documents and the posts pipeline (issues #267–#271 still open). Specs: [PRB](../specs/v1/01-problems.md), [ENT](../specs/v1/02-entitlements.md), [ADM](../specs/v1/03-admin.md), [PST](../specs/v1/04-posts-pipeline.md), [PSR](../specs/v1/05-problem-sites.md) | Built with URL rules and no content scripts or host permissions ([ADR-0011](adr/0011-ingest-v2.md), [ADR-0015](adr/0015-user-problem-rules.md)); ADR-0006 unchanged. |
| v2 | Exercise results/attempts history | New tables; likely per-platform parsing; data retention policy. |
| v2 | **Paid track** (moved from v1, #301, product owner 2026-12-01): the paid feature, the price, the merchant of record, and the privacy-page and landing changes ("There's no paid plan"). Needs usage data first ([v1 discovery](../specs/v1/00-discovery.md) D23 and open points) | Builds on the limits foundation ([ADR-0012](adr/0012-entitlements.md), ENT-12): a new `plans` row, a per-account plan record written only by the server from the payment webhook. |
| v3 | Study patterns & richer analytics (time of day, consistency) | Aggregation views/materialization; still RLS-scoped. |
| v4 | Spaced repetition | Scheduling model, notifications. |
| v5 | AI-generated insights & recommendations | Server-side LLM calls, cost controls, explicit consent, prompt-injection boundaries. |
| Distribution | Chrome Web Store listing | **Delivered** ([STORE](../specs/store/00-chrome-web-store.md), #128): the extension is in the Chrome Web Store (0.4.0 live, product owner's check of 2026-12-01). The `tabs` permission is kept (ADR-0006). |
| UX | Custom date range; onboarding presets for common study sites | Deferred from v0 (DASH §7). |
| Auth UX | "One login": connect the extension automatically on dashboard sign-in, and sign it out together with the dashboard in the same browser | Discussed 2026-11-05; v0 keeps separate sign-ins (AUTH-04). Fits the current design: sessions stay separate, only the `CONNECT`/`DISCONNECT` messages are triggered automatically. |

Also deferred: goals, streaks/gamification, mobile apps, Notion integration. (Paid plans: see the v2 paid track above.)
