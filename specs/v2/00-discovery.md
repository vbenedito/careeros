# 00 — v2 discovery (decision record)

Status: **Approved (2026-12-07)** — decisions D1–D33 recorded; gate 5 issue list approved; the open points below are not decided · Owner: product owner · Tech lead: Claude · Started: 2026-12-07 · Issue: #314 · PR: #313

Amended 2026-12-07 (#318): D7, see [01-diagnosis.md](01-diagnosis.md) section 2 — counts and the last 20 accepted only; the full solved list is not public.

This page records the v2 decisions the product owner made on 2026-12-07, the facts the tech lead checked in the repository, and the points still open. It is not a spec. The v2.0 spec is written only after the design issue and the two spikes are done (D25, D26); then the spec and its issues go to gate 5 ([contributing](../../docs/process/contributing.md)).

Related: [roadmap](../../docs/roadmap.md), [ADR-0016](../../docs/adr/0016-llm-stack.md) (AI stack and prompt-injection boundary, proposed), [ADR-0017](../../docs/adr/0017-content-script-host-permissions.md) (content script and host permissions for v2.1, proposed). Format follows the [v1 discovery](../v1/00-discovery.md).

## Vision

CareerOS becomes an **AI mentor that knows the user's real study history**. v1 knows where and how long the user studies, and which problems they open. v2 uses that history, plus the user's public LeetCode profile, to say what the user is good at, what they neglect, and how good their accepted code is.

## Settled decisions (product owner, 2026-12-07)

These were decided by the product owner before this record was written. They are not reopened here. Where one of them touches an approved spec or ADR, the point is listed under [Questions for the product owner](#questions-for-the-product-owner-conflicts-with-approved-specs-and-adrs), not changed.

**Scope and order**

| # | Decision |
|---|---|
| D1 | Vision: an **AI mentor that knows the user's real study history**. |
| D2 | v2 = **A (diagnosis)** + **B (AI code review)**. **Video transcription** and a **chat assistant** are **not** in v2; they are later roadmap candidates. |
| D3 | v2 ships in two releases: **v2.0 = diagnosis (A)**, **v2.1 = AI review (B)**. |
| D4 | The **v1 posts pipeline (#267–#271) is finished first**. v2 planning documents may be written in parallel; v2 **implementation** starts after the pipeline. |
| D5 | **Validation:** the product owner uses v2 for his own interview prep, plus feedback from any active user. **No beta-tester recruiting.** |

**v2.0 — diagnosis (A)**

| # | Decision |
|---|---|
| D6 | Platforms: **LeetCode and NeetCode**. |
| D7 | Day-one data: the user enters their **public LeetCode username**; the server imports the solved problems by topic and difficulty from the public profile. **NeetCode has no public profile**, so for NeetCode only the data tracked from now on is used. |
| D8 | A **problem catalog** in the database (topics and difficulty per problem), built from public LeetCode question data and the **NeetCode 150/250** list. **No AI classification.** *Amended 2026-12-27 (#391, product owner):* the NeetCode 150/250 lists are not used (NeetCode terms). The diagnosis has its own 21 topics and a goal per user ([DGN-22, DGN-49](01-diagnosis.md)). |
| D9 | Diagnosis = **numbers and rules** (strengths and gaps per topic, days since each pattern was practiced) + **one short AI paragraph**, generated **at most once per week per user** and **cached**. |
| D10 | v2.0 therefore **builds the LLM infrastructure** (D21–D23). |
| D11 | **No new extension permission in v2.0.** |

**v2.1 — AI review (B)**

| # | Decision |
|---|---|
| D12 | The submission **result** (status, language, runtime) is read **automatically**. The **code** is sent only when the user clicks **"Review with AI"**. |
| D13 | The button is **injected next to the submission result** on LeetCode and NeetCode. The extension popup has a fallback **"Review last submission"** button. The review opens **in the dashboard** (new tab). **No side panel.** |
| D14 | **Accepted → full review.** **Wrong Answer / Time Limit Exceeded → hint mode**: it points to the issue and **never gives the solution**. |
| D15 | A **fixed review card**, JSON **validated by a schema**: problem pattern, time and space complexity, cleaner approach, what to say in the interview, score 1–5. |
| D16 | Code and review are **stored**, with a **delete option**, and are **deleted with the account** (the PRB-16 pattern, [01-problems](../v1/01-problems.md)). |
| D17 | v2.1 needs a **content script + host permissions on `leetcode.com` and `neetcode.io`**, new privacy copy, a new store description and a **new Chrome Web Store review**. |

**Monetization**

| # | Decision |
|---|---|
| D18 | **Diagnosis is free.** **Reviews are free up to 10 per month.** No payment and no paid-plan waitlist in v2; payments come later as a **separate initiative**. |
| D19 | At the limit the button shows **"Monthly limit reached, resets on &lt;date&gt;"**. No mention of a paid plan. |
| D20 | Limits live in the **entitlements config** ([ENT](../v1/02-entitlements.md), [ADR-0012](../../docs/adr/0012-entitlements.md)): **300 reviews/month fair use** (reserved for the future paid plan), **max code size 20 KB**, **at most 1 review per 10 s per account**. |

**AI stack** (proposed design in [ADR-0016](../../docs/adr/0016-llm-stack.md))

| # | Decision |
|---|---|
| D21 | LLM calls **only on the server** (Next.js route handlers on Vercel). The API key is **never in the extension**. |
| D22 | A **thin provider interface**. Start with **Anthropic**: a **mid-size model for reviews**, a **small model for the weekly paragraph**. |
| D23 | Prompt-injection rules: code and problem text are **data, never instructions**; the model has **no tools**; the output is **schema-validated JSON**; the dashboard **never renders model output as HTML**. |

**Language, design and spikes**

| # | Decision |
|---|---|
| D24 | **English everywhere**: product, reviews, specs, ADRs, issues. |
| D25 | **One design issue before the v2.0 spec is final.** It defines the new dashboard navigation and the diagnosis and review screens: a journey map, a design critique and a visual prototype. |
| D26 | **Two spikes before implementation.** **S1:** can the server read the public LeetCode profile (solved by topic and difficulty) reliably; what are the limits and risks? **S2:** how does the submission result appear in the LeetCode and NeetCode DOM (or network), and how stable is it? |

**Answers to the tech lead's questions (product owner, 2026-12-07)** — see [Questions](#questions-for-the-product-owner-conflicts-with-approved-specs-and-adrs) for the full text of each

| # | Decision |
|---|---|
| D27 | (Q1) The problem catalog **may link a NeetCode problem to its LeetCode problem, for diagnosis only**. Time totals stay per site (PRB-11, PRB-19). The v2.0 spec carries a dated PRB-19 amendment. *Amended 2026-12-27 (#391, product owner):* the link is dropped. A NeetCode problem counts only when it has the same slug on LeetCode ([DGN-16](01-diagnosis.md)). |
| D28 | (Q2) **The only active user is the product owner.** So the cost of option 1 in [ADR-0017](../../docs/adr/0017-content-script-host-permissions.md) (Chrome disables existing installs on an update with a new required permission) does not apply. The ADR's recommendation changes to option 1; the final choice is made when the ADR is accepted, before the v2.1 spec. |
| D29 | (Q3) The new public claim that replaces "Never reads page content" is **worded when the v2.1 spec is written**, not now. |
| D30 | (Q4) Review limits are **new columns on the `free` plan only** (10 reviews per month, 20 480 bytes of code, 10 s between reviews). **300/month is a planned constant** in the spec and ENT-12, with **no second `plans` row**. |
| D31 | (Q5) Confirmed: the v2.1 spec amends SEC-01, SEC-03, STORE-03, STORE-08 and the manifest test; [ADR-0017](../../docs/adr/0017-content-script-host-permissions.md) records why. |
| D32 | (Q6) Confirmed: the old v2 "attempts history" row moves to later; the old v5 "AI insights" row is covered by v2 ([roadmap](../../docs/roadmap.md)). |
| D33 | (Q7) Confirmed: a tracking issue for this record is created at gate 5, as #175 was for v1. |

## Facts gathered by the tech lead (2026-12-07)

- **Permissions today.** SEC-03 and STORE-03: exactly `alarms`, `idle`, `storage`, `tabs`; no host permissions; no `scripting`. SEC-01: "The extension has **no content scripts**", and page content is never collected. [ADR-0006](../../docs/adr/0006-tabs-permission.md) (update 2026-11-11): the permission set stays exactly SEC-03. These are enforced in code: the manifest test checks the permission set (SEC acceptance 1), and STORE-08 makes CI **fail** on any `host_permissions`, optional permissions or `content_scripts` in the store zip.
- **Public claims that v2.1 makes untrue on LeetCode and NeetCode.** Store description "Never reads page content" (`apps/extension/manifest.config.ts`, checked by `manifest.config.test.ts`); landing FAQ 1 "never reads page titles or content" (`apps/web/lib/landing/content.ts`, tested in `page.test.ts`; [content.md](../../docs/landing/content.md)); [architecture overview](../../docs/architecture/overview.md) "CareerOS never reads page content"; README; marketing documents ([voice](../../docs/marketing/voice.md), [persona](../../docs/marketing/persona.md), [launch kit](../../docs/marketing/launch-kit.md), [content pillars](../../docs/marketing/content-pillars.md)) and posts already published with this claim.
- **v2.0 needs no extension change.** Diagnosis uses data already on the server (time, problem slugs when "Track coding problems" is on) plus the server-side import (D7). So v2.0 needs no `EXTENSION_FEATURES` gate (ENV-05c). v2.1 does: its dashboard parts and copy must be gated by the extension version that ships the content script.
- **Problems per site.** PRB-19: a problem is the pair domain + slug; "there is no mapping between sites and no merging, in v1 or in the data" (product owner, 2026-11-19). NeetCode slugs can differ from LeetCode slugs (`two-integer-sum` vs `two-sum`).
- **Problem tracking is off by default** (PRB-01, D16 of v1). With it off, the server has time per site but no problem slugs.
- **Entitlements.** `public.plans` has one row, `free`, with one column per limit (`max_tracked_domains`, `max_problem_rules`); ENT-12 describes how a paid plan plugs in later. The landing page says "There's no paid plan" (LAND-03), which stays true in v2 (D18).
- **No LLM infrastructure** exists: no provider SDK, no AI route, no AI secret, and the privacy page lists no AI processor (SEC-13).
- **Roadmap before this record:** v2 = "exercise results/attempts history" and the paid track; v5 = "AI-generated insights & recommendations" with the note "explicit consent".
- **Open v1 issues of the posts pipeline:** #267, #268, #270, #271 (#269 is closed).
- **Users:** the product owner is the only active user (product owner, 2026-12-07).

## Open points

Not decided. Each says where it gets decided. The tech lead's recommendation is given where there is one.

| # | Open point | Decided in | Recommendation |
|---|---|---|---|
| O1 | **Monthly reset.** Calendar month or rolling 30 days? In which time zone (UTC, or the user's)? This sets the date in "resets on &lt;date&gt;" (D19). | v2.1 spec | Calendar month in UTC; the message shows the date in the viewer's time zone |
| O2 | **What counts against the 10 reviews.** Hint mode? A failed provider call? An output that fails the schema? | v2.1 spec | Only reviews that are stored count; failures do not |
| O3 | **Is the automatically read result stored** (an attempt history), or only kept in the extension to enable the button? If stored, it is new collected data (SEC-01 inventory) and overlaps the old roadmap item "attempts history". | v2.1 spec | Keep only the last result in the extension; store it only with a review |
| O4 | **Opt-in.** Is result reading on only when "Track coding problems" is on, or does AI review have its own setting? Does diagnosis need the setting on, or does it work from imported LeetCode data alone? | v2.0 / v2.1 specs | Review has its own opt-in (with option 1 of ADR-0017 the content script stays inert until it is on); diagnosis works without the setting but says it sees more with it on |
| O5 | **LeetCode username ownership.** Any public username can be entered; it is not verified. Acceptable? Changing or removing the username deletes the imported data? | v2.0 spec | Accept (the data is public); remove = delete imported data |
| O6 | **Import refresh.** One-time import, or a periodic refresh (how often)? | S1, then v2.0 spec | Decide from S1's limits |
| O7 | **Consent and processor for the LLM.** The privacy page must name the provider as a processor and the international transfer (SEC-13). Is an explicit opt-in needed before study data goes to the provider (weekly paragraph) and before the first review? The provider's data-retention terms must be checked. | v2.0 spec, ADR-0016 acceptance | A one-time opt-in on first use of each AI feature; numbers-only diagnosis works without it |
| O8 | **Cost controls.** A global monthly spend cap and a kill switch; max output tokens per task. The numbers are not decided. | v2.0 spec | Kill switch + monthly cap, values set by the product owner |
| O9 | **Problem text.** D23 mentions "problem text". Is the problem statement sent to the model? From the page or from the catalog? Is it stored? (Problem statements are the sites' content.) | S2, v2.1 spec | Send title, slug, difficulty and catalog topics; do not store statement text |
| O10 | **Weekly paragraph timing.** A fixed weekday, or the first dashboard view 7 days after the last paragraph? | v2.0 spec | First view after 7 days (no scheduler needed) |
| O11 | **Catalog sources and terms.** Terms of use of the public LeetCode question data; source and terms of the NeetCode 150/250 list; how the catalog is refreshed. *Amended 2026-12-27 (#391, product owner):* the NeetCode list part is closed: the lists are not used ([V6](01-diagnosis.md#8-verification-items-for-the-tech-lead)). | S1, v2.0 spec | — |
| O12 | **Exact models.** D22 names a mid-size and a small model; the exact model IDs and prices are set at implementation, in config. | v2.0 implementation | — |
| O13 | **How the extension reads the code.** The code editor's text is not plain DOM text; reading it may need a page-world script, the site's own storage, or the submit request. | S2, then ADR-0017 | — |
| O14 | **Hint mode can be bypassed.** The status is read from the page, so a user could change it and get a full review on a wrong answer. Acceptable (own data, own limit)? | v2.1 spec | Accept |

## Questions for the product owner (conflicts with approved specs and ADRs)

The tech lead did **not** resolve these. **All seven were answered by the product owner on 2026-12-07** (D27–D33); the questions are kept as asked.

1. **PRB-19 (no mapping between sites) vs the catalog (D8).** The NeetCode 150/250 list is a list of LeetCode problems, and the diagnosis is per topic across both sites. To give a NeetCode problem its topics and difficulty, and to count a problem solved on both sites once, the catalog must link a NeetCode slug to a LeetCode problem. PRB-19 says there is no mapping "in v1 or in the data". *Recommendation:* allow a link **in the catalog, for diagnosis only**; keep time totals per site exactly as PRB-11 and PRB-19 say. This needs a dated PRB-19 amendment.
2. **SEC-01, SEC-03, STORE-03, STORE-08 and ADR-0006 vs D17.** D17 changes them; this is confirmation, not a new decision: the v2.1 spec amends SEC-01 ("no content scripts"), SEC-03 and STORE-03 (the permission list), STORE-08 (the CI check that fails on content scripts and host permissions) and the manifest test, and ADR-0017 (proposed) records why. Please confirm this is the route.
3. **Static or optional host permissions (ADR-0017).** D17 says "content script + host permissions". The ADR recommends **optional** host permissions requested when the user turns on AI review, with a content script registered at run time (this adds the `scripting` permission). The reason: a new required host permission makes Chrome **disable the extension for every existing user on update** until they accept the new warning. Which one do you want?
4. **Public claims (store, landing, privacy page, README, marketing).** "Never reads page content" becomes untrue on LeetCode and NeetCode in v2.1. This changes what the product claims, so per [agents.md](../../docs/process/agents.md) §2 it is your decision, not the copy agent's. *Recommendation:* gate the new copy with `EXTENSION_FEATURES` (as PRB-23 did) and narrow the claim to "Reads only the submission result on LeetCode and NeetCode, and your code only when you click Review with AI". Marketing posts already published stay as they are (they were true when posted).
5. **Where the 300/month fair-use number lives (D20).** ENT-01 has one row, `free`, and there is no paid plan in v2. A second `plans` row for an unsellable plan would be dead data. *Recommendation:* add columns to the `free` row only (reviews per month = 10, max code bytes = 20 480, minimum seconds between reviews = 10); record 300 as a planned constant in the v2.1 spec and ENT-12, with no row.
6. **Roadmap items replaced.** The old v2 "exercise results/attempts history" and v5 "AI-generated insights" rows are replaced by this v2 (see [roadmap](../../docs/roadmap.md)). Whether v2.1 keeps an attempts history depends on O3. Confirm.
7. **Process: no issue for this PR.** AGENTS.md §3 asks for a branch `NN-short-name` and `Closes #NN`; the task said not to create GitHub issues yet. The branch is `v2-discovery` and the PR closes nothing. Should a tracking issue be created at gate 5 for this record, as #175 was for v1?

## What comes next

```mermaid
flowchart LR
  R["This record + roadmap + ADR-0016/0017 (proposed)"] --> G["Product owner approves the issue list"]
  G --> DS["Design issue (D25)"]
  G --> S1["Spike S1: LeetCode profile"]
  G --> S2["Spike S2: submission result"]
  P["v1 posts pipeline #267–#271"] --> IMPL
  DS --> SPEC["v2.0 spec + gate 5"]
  S1 --> SPEC
  SPEC --> IMPL["v2.0 implementation"]
  S2 --> SPEC21["v2.1 spec (after v2.0)"]
```

## Gate 5: approved issue list (2026-12-07)

Approved by the product owner on PR #313. ADR-0016 and ADR-0017 stay **Proposed**: ADR-0016 is accepted with the v2.0 spec (#318), ADR-0017 before the v2.1 spec. Model and review follow [agents.md](../../docs/process/agents.md) §1–2. Every implementation issue (#319–#327) waits until the v1 posts pipeline (#267, #268, #270, #271) is done (D4).

| Issue | Title | Depends on | Model · review |
|---|---|---|---|
| #314 | Discovery record (this page), roadmap, ADR-0016/0017 proposed | — | tech lead · product owner's check |
| #315 | Design: dashboard navigation, diagnosis and review screens (D25) | #313 | Sonnet · design-critique agent; product owner approves |
| #316 | Spike S1: public LeetCode profile from the server | #313 | Sonnet · Sonnet |
| #317 | Spike S2: submission result on LeetCode and NeetCode | #313 | Sonnet · Opus |
| #318 | v2.0 spec (diagnosis, catalog, import, LLM), amendments, ADR-0016 accepted; gate 5 for v2.0 | #315, #316 | Opus · Sonnet |
| #319 | DB: problem catalog | #318 | Sonnet · Opus |
| #320 | DB: LeetCode username, imported problems, diagnosis cache, AI call metadata | #319 | Sonnet · Opus |
| #321 | Web: LLM stack (ADR-0016) | #318 | Opus · Opus |
| #322 | Web: LeetCode profile import route | #320 | Sonnet · Opus |
| #323 | Shared: diagnosis rules | #319 | Sonnet · Sonnet |
| #324 | Web: weekly AI paragraph | #321, #323, #320 | Sonnet · Opus |
| #325 | Web: navigation, diagnosis screen, LeetCode username setting | #315, #322, #323, #324 | Sonnet · Sonnet + copy agent |
| #326 | Privacy page and architecture docs | #321, #322 | Sonnet · privacy-copy agent; product owner |
| #327 | v2.0 release and validation | #325, #326 | Sonnet · product owner's check |
| #328 | Epic: v2.1 AI code review (broken down after v2.0 and #317) | #327, #317 | per issue |

Order: #315 ∥ #316 (and #317 when a slot is free) → #318 → after the posts pipeline: #319 ∥ #321 → #320 ∥ #323 → #322 ∥ #324 → #325 ∥ #326 → #327. At most two agents at once, on file areas that do not overlap (AGENTS.md §4).
