# Sessions: how a Claude session runs

Type: living · Owner: tech lead · Last reviewed: 2026-12-29 (#326)

How one working session (one Claude window) starts, splits work between agents, reports to the product owner and hands over to the next session. Model routing and review depth are in [agents.md](agents.md); the workflow per issue and the definition of done are in [contributing.md](contributing.md); the hard rules are in [AGENTS.md](../../AGENTS.md). This page does not repeat them.

## 1. Two kinds of handoff

| Kind | Where | Changes | Size |
|---|---|---|---|
| **Rules** (this page, agents.md, contributing.md) | This repository | Rarely, by PR | As long as needed |
| **Status** (what is done, what is next, open PRs, branches to delete) | One short doc in the product owner's claude.ai Project | Once per merged PR or at the end of a session | One page; no history |

The status doc points here for rules and never copies them. Rewrite it in one go, not after every step: every change to a Project doc reloads it for every chat in the Project. When a lesson is worth keeping, add it to §6 by PR instead of the status doc. Delete old status docs when they are folded in.

## 2. Starting a session

1. Read the status doc and only the files the task needs. Small context per window gives better answers and costs less.
2. Clone shallow (`git clone --depth 1`) and read [AGENTS.md](../../AGENTS.md).
3. List open PRs and check what is already merged before planning (`gh api 'repos/vbenedito/careeros/pulls?state=open'`, search the issue number). **Never build an issue that already has an open PR.**
4. A new request from the product owner becomes a GitHub issue first (scope, spec IDs, rules), then a branch `NN-short-name`.
5. Plan the agents (§3) before writing code.

## 3. Who does what

| Role | Model ([agents.md](agents.md) §1) | Does | Does not |
|---|---|---|---|
| **Tech lead** (main session) | The window's model | Talks to the product owner, plans, writes issues and spec amendments, gives agents the facts, integrates, runs the final checks, merges, keeps the status doc and the ledger | Bulk building or bulk reading: it delegates them to keep its own context small |
| **Build agent** | Sonnet; Opus for sync, auth, security, data integrity, concurrency | Builds one issue on its branch: tests named after spec IDs, code, docs, local checks, PR text | Merge, talk to the product owner, change scope |
| **Review agent** | By risk ([agents.md](agents.md) §2); never the builder | Reviews the diff (spec, security, correctness, tests, scope, accessibility, responsive layout) and returns APPROVE or CHANGES with HIGH / MEDIUM / LOW findings | Edit, push, comment on GitHub |
| **Copy review agent** | Sonnet | Approves user-facing wording against the specs and [voice](../marketing/voice.md) | Decide behaviour or product claims |
| **Marketing review agent** | Sonnet | Approves marketing documents and post records (PST-37) | Merge post records (PST-08) |
| **Helper agent** | Haiku | Mechanical, read-only work: CI log triage, file lists, link checks, screenshots | Judgement calls |

Rules for agents (from [agents.md](agents.md) §3, short): at most two at once on separate files; the prompt carries the facts (file paths, spec IDs, decisions, **and the integration, E2E and responsive tests that touch the changed markup**); fixes go to the same agent; a re-review reads only the new diff; every agent reports its tokens and a `Skills used:` line.

Complex CSS or animation work that can hide content or break accessibility (pause controls, scroll-driven animation, print) gets an Opus review, like other high-risk changes.

## 4. Reporting to the product owner

- The tech lead merges on its own when CI is green and the review depth of [agents.md](agents.md) §2 is met ([contributing.md](contributing.md), amended 2026-12-09). Do not ask for "approved" on each PR.
- Still for the product owner: behaviour, scope, priorities, cost, security, a dependency with a real trade-off, anything that changes what the product claims to store or do, and `ops-workflow:` PRs (PST-32).
- When a request conflicts with a rule (for example an accessibility requirement), give two to four short options with the trade-off and a recommendation, then follow the choice.
- Write in clear, simple sentences. Ask one short question at a time; for a choice, offer options.
- Every report has a `Skills used:` line ([agents.md](agents.md) §6).
- **Visual changes** (dashboard, landing page, extension popup): say that the change is visual and give test steps both **locally** (before merge) and **on production** (after deploy). For an extension change, also give a build to load in Chrome. Before showing a visual change, ask whether the product owner wants a video, screenshots or only a written explanation; never send a video unasked.
- Report only what was run and seen. If something reported turns out wrong, say so plainly and fix it.

## 5. Ending a session

1. Merge what is ready; leave nothing half-pushed.
2. Update the status doc once: done, next tasks with an owner, open PRs, branches to delete (the sandbox proxy refuses branch deletes, so the product owner deletes them).
3. Write the ledger file ([agents.md](agents.md) §6). If the session cannot reach `careeros-ops`, say so in the last message.

## 6. Lessons from past sessions

Planning
- Check what is already merged before planning an issue; a read-only Sonnet gap audit (requirement → file:line → gap) gives a clear plan fast.
- Check facts the product owner gives against the repository before using them.
- When the product owner approves an action with a condition (a time, a PR number), keep the condition. A bare "approved" before a PR exists is not approval for that PR.
- Give agents the exact file for each requirement ID (grep the definition line, not only mentions). Exact file lists kept builders at 140–200k tokens instead of ~350k.

Building and checking
- Before pushing a markup change, search `apps/web/tests` and `apps/extension/tests` (e2e and responsive) for the old markup.
- Measure what an animation does over time and scroll, not only its final state; check print, reduced motion and the pause control.
- Agent fixes can drop code silently: after any agent commit, stash or merge, compare `git diff main...branch` and the Biome counts with `main`.
- Check which secrets each ops job has before relying on them.
- pgTAP connects to the database directly, so rules that Supabase applies only to API connections do not show there. Example: `safeupdate` refuses an `UPDATE` or `DELETE` without `WHERE`, inside functions too (#387). They show only in the integration tests or in the static check of `db-parity.test.ts`.
- A page under a `loading.tsx` starts a 200 stream before its own `notFound()` runs, so a hidden page needs its 404 in `proxy.ts`. Test the HTTP status, not a mocked `notFound` (#325).
- A Vitest `include` list of folders can leave test files out: `apps/web/proxy.test.ts` never ran until #395. After adding a test file, check that its name is in the output.
- A Supabase CLI bump also changes the pin in `.github/workflows/migrate.yml` (ENV-08).

Tools and sandbox
- `gh` GraphQL is blocked: use `gh api` REST. REST cannot take a PR out of draft, so open PRs as non-draft.
- Force-pushing to a Dependabot branch is blocked: open an own PR with the same bumps.
- Do not mix branch deletion into another command; the permission check blocks the whole command.
- No Docker in the cloud sandbox: integration and E2E run in CI only. The CI "Database" job runs integration first, and an early failure hides E2E failures.
- Sites such as leetcode.com and neetcode.io are blocked from the sandbox: give the product owner a probe to run, export only allow-listed fields, never commit raw exports.

Posts pipeline
- GitHub scheduled runs are often hours late; do not plan around the exact cron time.
- A code change that needs a new workflow flag ships with its pin in one `ops-workflow:` PR.
- Before changing slot rules, list everything tied to the old time: crons, daily job times, Claude scheduled tasks, alert timing.
- Opening a record PR in `careeros-ops` starts the render job, which creates a release; closing the PR does not remove it. Do not bundle docs changes with a record PR.
