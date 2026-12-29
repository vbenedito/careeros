# 01 — Diagnosis (v2.0)

Status: **Proposed** (waits for gate 5 of v2.0) · Issue: #318 · Source: [v2 discovery](00-discovery.md) D6–D11, D21–D27, O4–O8, O10, O11 · Design: [01-design](01-design.md) (#315) · Spike: [0005 LeetCode profile](../../docs/history/spikes/0005-leetcode-profile.md) (#316) · Related ADRs: [0016](../../docs/adr/0016-llm-stack.md) (LLM stack, accepted with this spec), [0012](../../docs/adr/0012-entitlements.md) (entitlements)

This spec defines v2.0: the import of the public LeetCode profile, the problem catalog, the diagnosis numbers and rules, the weekly AI paragraph and the LLM infrastructure it needs. AI code review is v2.1 and is not specified here. The IDs are untested until #319–#327 add their tests.

Amended 2026-12-27 (#391, product owner): own topic list and a goal per user in place of the NeetCode lists (V6). Changed: §3, DGN-16, 17, 20..27, 30, P3, V6, acceptance 8 and §6. New: DGN-49..55.

Amended 2026-12-27 (#324, product owner): DGN-30, the 7 days also count from the last successful AI call, so deleting the paragraph does not restart them; the 60 minutes work the same way.

Amended 2026-12-27 (#322, product owner): the real-route test of DGN-14 runs in production after the merge, with one exception to DGN-12 for the minutes of the test; V5 closed without an official source.

Amended 2026-12-28 (#325): the screens. Final places and texts of DGN-11, 25, 27, 35, 45..48, 55; new DGN-56 (release switch, `DIAGNOSIS_ENABLED`, product owner).

Amended 2026-12-29 (#326): the privacy page text of SEC-13 is written; V3 and V4 closed; DGN-12 and DGN-56 record one exception for a short product owner test before that text was live.

Amended 2026-12-29 (#399, product owner): the AI model is a server setting, and OpenAI is a second provider. New: DGN-57. Changed: DGN-31, 36..38, 41, 44, 56, V1..V4 (also answered for OpenAI in ADR-0016).

Amended 2026-12-29 (#327): V7 closed (LeetCode `robots.txt`); the import and the catalog build are unchanged.

Amended specs (each carries an `Amended 2026-12-07 (#318)` line): [PRB-19 note in 05-problem-sites](../v1/05-problem-sites.md), [SEC-13 and the data inventory](../v0/07-security-privacy.md), [DATA](../v0/04-data-model.md) (DATA-12, DATA-19..25), [DASH](../v0/06-dashboard.md) (DASH-01, routes, DASH-19, DASH-20). ENT is **not** changed: v2.0 adds no plan limit (diagnosis is free, D18; the import cooldown and the weekly cadence are product constants, not plan limits).

## 1. Objective

Tell the user what they are good at and what they neglect, per topic, from data CareerOS can honestly know. The numbers come first. A short AI paragraph, at most once a week, turns them into one clear suggestion.

## 2. Decisions recorded in this spec (product owner, 2026-12-07)

| # | Decision |
|---|---|
| D7 (reworded) | The public LeetCode profile gives **counts** by difficulty and by topic, the languages used, and **only the last 20 accepted submissions**. The full list of solved problems is **not** available. "Days since practiced" (D9) comes only from those last 20 and from data CareerOS already tracks (problem slugs, when **Track coding problems** is on). |
| Terms of use | **Option 1 of the spike (strict limits)**: import only when the user asks; one user at a time; a cooldown (24 h; an import when the username is saved, then a manual refresh, O6); a clear User-Agent; stop on any 403 or 429; store counts only. The product owner accepts the remaining terms risk (spike rating: high). |
| Vercel IP test | **Early test works** (2026-12-07, region `iad1`, 21/21 calls HTTP 200 with JSON; section 9). The real route works too (2026-12-27, production, region `iad1`; DGN-14). |
| Q1 | The page is called **Diagnosis**. |
| Q2 | The landing page after sign-in stays **Dashboard**. |
| Q3 | "Not enough data" is accepted: a topic with no known date shows no date. |
| Q4 | A topic's status comes **only from the solved share**. A known date older than 30 days adds the note "Not practiced for a while". |
| Q7 | (v2.1) The monthly review limit uses the **calendar month in UTC**; the reset date is shown in the viewer's time zone. Recorded here; specified in the v2.1 spec. |
| Q8 | **No** link from a gap to a list of problems in v2.0. |
| Q10 | A **one-time notice on first use of each AI feature**. This spec includes the notice for the weekly paragraph (DGN-31). |
| Q11 | (v2.1) Show "N of 10 left" next to the review button. Recorded here; specified in the v2.1 spec. |
| Q5, Q6, Q9 | (v2.1, AI review) **Proposed, decide in the v2.1 spec**: Q5 hint mode shows nothing that names the technique or the fix; Q6 each stored review counts, so a full review after a hint is a second review; Q9 AI review gets its own on/off card in Settings. |
| Q12 | Marketing voice for v2: **out of scope, parked**. |

## 3. Constants

Values marked **TL** are the tech lead's proposals, confirmed by the product owner on 2026-12-07 (P1). Values marked **PO** were set by the product owner on 2026-12-07 (P2).

| Name | Value | Notes |
|---|---|---|
| `LEETCODE_GRAPHQL_URL` | `https://leetcode.com/graphql/` | The only LeetCode address the server calls |
| `LEETCODE_USERNAME_PATTERN` | `^[A-Za-z0-9_-]+$` | TL. Checked before any call. No official LeetCode rule found (V5) |
| `LEETCODE_USERNAME_MAX` | 30 | TL. Characters. No official LeetCode rule found (V5) |
| `LEETCODE_RECENT_AC_LIMIT` | 20 | The public cap seen in the spike. The import asks for exactly this many |
| `LEETCODE_IMPORT_COOLDOWN_H` | 24 | Decided. Hours between successful imports of one account |
| `LEETCODE_IMPORT_ATTEMPTS_MAX` | 5 | TL. Import attempts (success or failure) per account per rolling 24 h |
| `LEETCODE_IMPORT_CONCURRENCY` | 1 | Decided ("one user at a time"). Imports in flight across the whole service |
| `LEETCODE_IMPORT_TIMEOUT_MS` | 5000 | TL. Per call to LeetCode |
| `LEETCODE_BLOCK_PAUSE_H` | 24 | TL. After a 403 or 429, no import for anyone for this long |
| `LEETCODE_USER_AGENT` | `CareerOS/<web version> (+<SITE_URL>)` | Decided ("clear User-Agent"). Names the product and its public site. No personal email |
| `DGN_STRENGTH_MIN_SHARE` | 0.60 | TL, from the prototype; confirmed with the target of DGN-22 (P3) |
| `DGN_GAP_MAX_SHARE` | 0.35 | TL, from the prototype; confirmed with the target of DGN-22 (P3) |
| `DGN_STALE_DAYS` | 30 | Decided (Q4) |
| `DGN_GOAL_DEFAULT` | 30 | PO (2026-12-27). Solved problems per core topic (DGN-49) |
| `DGN_GOAL_MIN` | 10 | PO (2026-12-27) |
| `DGN_GOAL_MAX` | 100 | PO (2026-12-27) |
| `DGN_IMPORTANT_GOAL_SHARE` | 0.50 | PO (2026-12-27). Target of an important topic, as a part of the goal |
| `DGN_SMALLER_GOAL_SHARE` | 0.25 | PO (2026-12-27). Target of a smaller topic |
| `DGN_MEDIUM_HARD_MIN_SHARE` | 0.50 | PO (2026-12-27). Good limit of the difficulty metric (DGN-53) |
| `WEEKLY_SUMMARY_INTERVAL_D` | 7 | Decided (D9: at most once per week) |
| `WEEKLY_SUMMARY_MAX_CHARS` | 600 | TL. Schema limit of the paragraph |
| `WEEKLY_SUMMARY_MAX_OUTPUT_TOKENS` | 300 | TL |
| `WEEKLY_SUMMARY_TIMEOUT_MS` | 20000 | TL |
| `WEEKLY_SUMMARY_RETRY_AFTER_MIN` | 60 | TL. Wait after a failed generation before the next try |
| `AI_MONTHLY_SPEND_CAP_USD` | 5 | PO (P2, 2026-12-07), while the product owner is the only user. O8. Calendar month in UTC |
| `AI_ENABLED` | server-only env, `true`/`false` | O8 kill switch for every AI call. Missing = off |
| `LEETCODE_IMPORT_ENABLED` | server-only env, `true`/`false` | Kill switch for the import. Missing = off |
| `DIAGNOSIS_ENABLED` | server-only env, `true`/`false` | Release switch of the screens and their routes (DGN-56). Missing = off |

Mirrored in `packages/shared`; the spec is the source of truth.

## 4. Requirements

### 4.1 LeetCode username and import (D7, O5, O6)

- **DGN-01** In Settings, the user can save one **public LeetCode username** per account (card of DASH-20). The username is checked with `LEETCODE_USERNAME_PATTERN` and `LEETCODE_USERNAME_MAX` in the dashboard and again on the server. No password, cookie or token of LeetCode is ever asked for or stored.
- **DGN-02** **Not verified.** Any public username can be saved; CareerOS does not check that it belongs to the user (O5, P4 accepted). The card says the data is public.
- **DGN-03** **Remove or change.** Removing the username (with a confirm step that says what is deleted and that study time stays) deletes the username, every imported count and the cached weekly paragraph (DGN-29). Changing it deletes the old imported data first, then imports the new one (O5, P4 accepted).
- **DGN-04** **When an import runs.** Only on a user action: when the username is saved, and when the user presses **Import again**. Never on a schedule, never in the background, never while a page renders (spike e).
- **DGN-05** **Cooldown and attempts.** Every import of an account (on save, on a username change, after Remove and a new save, or by **Import again**) is allowed only `LEETCODE_IMPORT_COOLDOWN_H` after the account's last successful import. The time of that import is kept in a cooldown record that holds no username and no imported data and that Remove and a username change do not delete (DATA-20); it goes only with the account. During the cooldown the username can still be saved or removed, but no import runs; the card shows when the next import is allowed (viewer's time zone). Every attempt, by save or by button, counts against `LEETCODE_IMPORT_ATTEMPTS_MAX` per rolling 24 h. Both checks are on the server, under the per-user lock (DATA-09), so parallel requests cannot pass them.
  - *Amended 2026-12-28 (#325):* the card reads that time from `get_leetcode_next_import` (DATA-20), so it is also shown after Remove and a new save. It covers the cooldown and the attempts, not the service-wide pause.
- **DGN-06** **One at a time.** At most `LEETCODE_IMPORT_CONCURRENCY` import is in flight for the whole service. The check is in the database (it works across server instances). A second request gets "Busy, try again in a minute" and its attempt does not count.
- **DGN-07** **Calls.** One import sends at most two anonymous `POST` requests to `LEETCODE_GRAPHQL_URL`, with `LEETCODE_USER_AGENT`, no cookies and a `LEETCODE_IMPORT_TIMEOUT_MS` timeout each. They read only: whether the user exists (`matchedUser`), solved counts per difficulty (`submitStatsGlobal.acSubmissionNum`), solved counts per topic (`tagProblemCounts`) and the last `LEETCODE_RECENT_AC_LIMIT` accepted submissions (`recentAcSubmissionList`). No other field, no other endpoint, no retry.
- **DGN-08** **Stop on block.** On HTTP 403 or 429, or a body that is not JSON (for example a Cloudflare page), the import stops at once, stores nothing and pauses **all** imports for `LEETCODE_BLOCK_PAUSE_H`. During the pause every import answers "Couldn't read the profile now. Try again later." The pause is logged once (status code only).
- **DGN-09** **Validation.** The reply is validated with a schema in `packages/shared`. GraphQL `errors`, missing or wrong-typed fields: fail closed, store nothing, log the status only.
- **DGN-10** **What is stored (counts only).** From a valid reply the server stores: the solved count per difficulty (Easy, Medium, Hard, All); per topic (LeetCode tag slug), the solved count and the date of the most recent accepted submission among the last 20 whose slug is in the catalog with that tag (null when none); the import time. It does **not** store the submission list, titles, slugs, submission ids, languages, the profile's name, avatar, ranking or any other field. Topic counts are never added together (one problem has several tags).
- **DGN-11** **Errors shown** (design S4): `matchedUser` null → "We couldn't find this username, or the profile isn't public."; block, timeout or pause → "Couldn't read the profile now. Try again later."; busy → DGN-06. Each says what to do next. A failed import keeps the last good data.
  - *Amended 2026-12-28 (#325):* the screen adds what to do next: not found → "… Check the spelling and save it again."; after **Save** the message starts with "Username saved."; after a failed **Import again** of an imported profile it adds "Your last import is kept." Cooldown and attempts give the next allowed time.
- **DGN-12** **Kill switch.** With `LEETCODE_IMPORT_ENABLED` not `true`, the server never calls LeetCode; the card still saves and removes the username and says the import is turned off for now. `LEETCODE_IMPORT_ENABLED` is set to `true` in production only when the privacy page text of SEC-13 (amended #318, the LeetCode import part) is live and section 9 has a result that allows it (DGN-14). **One exception** (product owner, 2026-12-27): it may be `true` for the few minutes of the DGN-14 test, and is turned off right after it.
  - *Amended 2026-12-29 (#326, product owner):* a second one-time exception: it could also be `true` for the short production test of the screens (#325, reported 2026-12-29) before the privacy text was live, and must be off again after it.
- **DGN-13** **Fallback.** The diagnosis works with no username and with a failed import: it then uses tracked data only (DGN-23), as for NeetCode (D7).
- **DGN-14** **Vercel IP test.** Amended 2026-12-27 (#322, product owner): #322 is merged with the import off; then the product owner turns it on in production for a few minutes, runs one import of his own username through the real route, removes the username (which deletes the imported data, DGN-03) and turns the import off again. The tech lead records the result in section 9 (outcome and status codes only, no counts and no username). If LeetCode blocks it, `LEETCODE_IMPORT_ENABLED` stays off and the product owner decides the next step (spike f.2). The import is not released before section 9 has a result.

### 4.2 Problem catalog (D8, D27, O11)

- **DGN-15** The catalog holds, per LeetCode problem: frontend id, slug, difficulty, topic tag slugs, paid flag. Per topic: slug and display name. It holds **no** problem statement, solution or other text of the sites. Built from LeetCode's public question list. **No AI classification** (D8).
- *Amended 2026-12-27 (#391, product owner):* DGN-16 below is replaced. CareerOS does not use the NeetCode 150 and 250 lists (V6), and the catalog holds no list membership and no NeetCode slug. A tracked NeetCode problem counts only when the catalog has the same slug (the D27 link is dropped).
- **DGN-16** The catalog also holds the **NeetCode 150 and 250** membership of each problem, and, where the NeetCode slug differs, the NeetCode slug linked to its LeetCode problem (D27). The link is used **only** by the diagnosis. Time totals stay per site (PRB-11, PRB-19).
- **DGN-17** The catalog is built by a manual script run slowly from a developer machine, never on a user request. Changes ship as migration files (AGENTS.md §3). It is refreshed rarely (for example monthly, or when slugs are missing). The bulk read is accepted as one slow manual run with minimal fields (P5, 2026-12-07). The data load waits for V6 (NeetCode terms).
  - *Amended 2026-12-27 (#391, product owner):* the data load no longer waits for V6. The script fails, and names the slug, when a topic of DGN-22 is on no downloaded problem.
- **DGN-18** A slug in the user's data that is not in the catalog is ignored by the rules. It is not shown and is not an error.
- **DGN-19** The catalog has no user data. All signed-in users can read it; no client can write it.

### 4.3 Diagnosis numbers and rules (D9, Q3, Q4)

- **DGN-20** The rules are one pure function in `packages/shared` (#323). The same inputs always give the same output. No AI.
  - *Amended 2026-12-27 (#391, product owner):* the inputs also hold the goal (DGN-49). The output also holds the metrics (DGN-51..54). The topics come from the constant list of DGN-22, not from the catalog, so the rules work with an empty catalog.
- **DGN-21** **Per topic** the diagnosis shows: topic name; solved count (from the import; "—" with no import); status (DGN-22); days since practiced (DGN-23) or "Not enough data"; the stale note (DGN-24).
  - *Amended 2026-12-27 (#391, product owner):* each topic also has its group, its target and its practised count (DGN-50).
- **DGN-22** **Status** from the solved share only (Q4): **Strength** when share ≥ `DGN_STRENGTH_MIN_SHARE`; **Gap** when share < `DGN_GAP_MAX_SHARE`; **Steady** otherwise. The share is `min(solved / target, 1)`. **Target and topics (P3, product owner 2026-12-07):** the target of a topic is the number of NeetCode 250 problems with that tag (from the catalog, DGN-16); only tags that appear in the NeetCode 250 are listed. `solved` is the profile count for the tag, which covers every LeetCode problem with that tag, so the status means "has solved at least this many problems of this topic", not "has solved these NeetCode problems". With no import the status is "Not enough data".
  - *Amended 2026-12-27 (#391, product owner):* **topics and targets are CareerOS's own.** The 21 topics are fixed, keyed by LeetCode tag slug, with our display names, in three groups. **Core:** Array, String, Hash Table, Dynamic Programming. **Important:** Two Pointers, Sliding Window, Binary Search, Linked List, Stack, Tree, Depth-First Search, Breadth-First Search, Graph, Heap, Backtracking, Greedy. **Smaller:** Trie, Union Find, Topological Sort, Prefix Sum, Bit Manipulation. The target of a topic comes from the user's goal (DGN-49); the NeetCode 250 is not used. The share and the two limits are unchanged, and a status means "has solved at least this many problems of this topic". Other LeetCode tags are not listed.
- **DGN-23** **Days since practiced** for a topic = days from the most recent of these dates to today, in the viewer's time zone (DASH-07): (a) the imported date of DGN-10; (b) the last day studied of any tracked problem (all time, DATA-25) whose catalog topics include the topic, LeetCode slugs directly, NeetCode slugs through the link of DGN-16. With no such date: **"Not enough data"** and one line why: "Your public LeetCode profile shows only your last 20 accepted problems." Never "0 days", never blank, never the oldest known date (Q3). The same day shows "Today".
  - *Amended 2026-12-27 (#391, product owner):* in (b) a tracked problem of `leetcode.com` or `neetcode.io` matches the catalog by its slug; the NeetCode link of DGN-16 is dropped. The imported date of (a) also needs the catalog: the import links the recent submissions to topics through it (DGN-10). With an empty catalog **no** date is known; after the catalog is loaded, the user must import again to get imported dates.
- **DGN-24** **Stale note.** When a date is known and older than `DGN_STALE_DAYS`, the cell adds "Not practiced for a while". It never changes the status (Q4).
  - *Amended 2026-12-27 (#391, product owner):* unchanged; the same `DGN_STALE_DAYS` is the window of the recency metric (DGN-54).
- **DGN-25** **Summary numbers** at the top: solved Easy, Medium, Hard and All from the import, and "Profile imported &lt;date&gt;" (design finding 4).
  - *Amended 2026-12-27 (#391, product owner):* the difficulty counts are unchanged; DGN-53 adds one number made from them.
  - *Amended 2026-12-28 (#325):* the strip shows All, Easy, Medium and Hard, with "Problems solved on LeetCode. Profile imported Dec 27, 2026." (viewer's zone).
- **DGN-26** **Order.** Gap first, then Steady, then Strength, then "Not enough data"; inside a group, by topic name.
  - *Amended 2026-12-27 (#391, product owner):* unchanged; the 21 topics are always listed.
- **DGN-27** **Tracked data without the setting.** The diagnosis does not need **Track coding problems** on. With it off, DGN-23 (b) has no input (O4). The page then shows one line under the table: the diagnosis sees more with **Track coding problems** on (P6, 2026-12-07).
  - *Amended 2026-12-27 (#391, product owner):* with the setting off the practised count (DGN-50) gets no new problems either.
  - *Clarified 2026-12-29 (#326), as built in #325:* with the setting off but the problem history kept (PRB-16), the kept problems still count for DGN-23 (b) and DGN-50 until the user deletes that history. The privacy page says so.
  - *Amended 2026-12-28 (#325):* the line reads "The diagnosis sees more when problem tracking is on." with a link "Turn on Track coding problems" (the setting's name of the released version) to `/settings#problems`; with an empty catalog it says instead "Problem tracking is off. When practiced counts are available, they will use the problems it tracks." It shows only while problem tracking is released and off.
  - *Amended 2026-12-28 (#325):* while the catalog is empty, no topic has a date and the practiced count is unknown; each practiced cell shows "—" (screen reader: "Not available yet") and the line under the table then says "Practice dates and practiced counts aren't available yet." in place of the sentence of DGN-23.

**Goal, practised count and metrics** (*added 2026-12-27, #391, product owner*)

- **DGN-49** **Goal.** Each account has one goal: the number of solved problems per **core** topic. Default `DGN_GOAL_DEFAULT`, a whole number from `DGN_GOAL_MIN` to `DGN_GOAL_MAX` (DATA-13; no stored value means the default). Targets: core = goal, important = goal × `DGN_IMPORTANT_GOAL_SHARE`, smaller = goal × `DGN_SMALLER_GOAL_SHARE`, rounded half up (30 → 30, 15, 8; 20 → 20, 10, 5; 50 → 50, 25, 13). The user changes it with `PUT /api/settings/diagnosis-goal`; the server checks the range, and so does the database. It needs no extension.
- **DGN-50** **Practised**, per topic: the number of **different** catalog problems with this topic among the user's tracked problems of `leetcode.com` and `neetcode.io`, all time (DATA-25). The same slug on both sites is one problem; a slug that is not in the catalog is ignored (DGN-18). With an empty catalog the count cannot be known: "unknown", never 0; with a filled catalog and no tracked problem it is 0. Solved and practised are separate: practised is never added to solved and never changes a status.
- **DGN-51** **Coverage:** the number of topics that are a Gap and the number of topics. With no import: "unknown", never 0.
- **DGN-52** **Depth:** the number of topics with solved ≥ target, and the number of topics. With no import: "unknown", never 0.
- **DGN-53** **Difficulty:** the share of Medium and Hard among the solved problems, (medium + hard) / (easy + medium + hard). Good from `DGN_MEDIUM_HARD_MIN_SHARE`. With no import or nothing solved: "unknown".
- **DGN-54** **Recency:** the number of topics practised within `DGN_STALE_DAYS` (a known date of DGN-23 that is not stale), and the number of topics. It works with no import. When no topic has a known date: "unknown", never 0.
- **DGN-55** **What the page explains** (final texts and screens: #325). What each of the four metrics means. What is **not** measured: speed, how well the user explains a solution, and whether help was used. That the topics and targets are CareerOS's own guide, not an official rule.
  - *Amended 2026-12-28 (#325):* final texts are on the Diagnosis page in the panel "Signs of strength in DSA" (the four metrics, what is not measured, the own-guide line and the goal with a link to `/settings#diagnosis-goal`).

The four metrics, the target, the group and the practised count are **not** sent to the AI provider (DGN-31, DGN-32 are unchanged).

### 4.4 Weekly AI paragraph (D9, O7, O10, Q10)

- **DGN-28** The Diagnosis page shows at most one short AI paragraph, "This week's summary", above the topic table. The numbers never wait for it: the page renders the numbers first and asks for the paragraph separately.
- **DGN-29** **Cache.** One paragraph per user is stored (the latest only) with its creation time. It is reused until it is `WEEKLY_SUMMARY_INTERVAL_D` days old. It is deleted when the username is removed or changed (DGN-03) and with the account (DATA-12).
- **DGN-30** **When it is written** (O10, P7 accepted). On a Diagnosis view, when all of these hold: the notice was accepted (DGN-31); no paragraph exists or the last one is at least `WEEKLY_SUMMARY_INTERVAL_D` days old; the last failed try is at least `WEEKLY_SUMMARY_RETRY_AFTER_MIN` old; there is at least one topic with a status or a date. No scheduler. The server enforces "at most one paragraph per `WEEKLY_SUMMARY_INTERVAL_D` days per user" under the per-user lock, so two tabs cannot both generate one.
  - *Amended 2026-12-27 (#324, product owner):* the 7 days are also counted from the user's last `ok` call of the task `weekly_summary` in `ai_calls` (DATA-24), because the switch (DGN-36), Remove and a username change (DGN-03) delete the stored paragraph. Consequence: after such a delete no paragraph is shown until the 7 days end, and the reply gives the date of the next one. The 60 minutes are counted the same way, from the newest call that is not `ok` too (so a month at the cap writes at most one `refused_by_cap` row per user and hour). A try that never ended counts as failed from its start.
  - *Amended 2026-12-27 (#324):* the notice, the username and the import are checked again right before the call to the provider. When one of them changed, no call is made, and neither the 7 days nor the 60 minutes start. A change after that check cannot stop the call (a few milliseconds before it is sent, and while it runs): the paragraph is then neither stored nor shown, and the 7 days run, because the call was paid.
  - *Amended 2026-12-27 (#324):* the call is not started when too little of the request's time is left for the whole call and for storing its result. That is a failed try with no call.
  - *Reply (#324).* `POST /api/diagnosis/summary` answers `200` with one `status`: `ready` (`paragraph`, `createdAt`), `notice`, `not_due` (`nextAt`), `no_data` (no topic has a status or a date), `busy` (another view is writing it) or `unavailable` (DGN-35, and during the 60 minutes). A stored paragraph is returned also while AI is off: it needs no call.
  - *Amended 2026-12-27 (#391, product owner):* a goal change (DGN-49) during a weekly paragraph does not void it, and a stored paragraph is not rewritten until it is due. It can therefore describe statuses of the old goal for up to 7 days.
- **DGN-31** **One-time notice (Q10, O7).** Before the first paragraph, the summary area shows a notice instead: "This summary is written by AI. To write it, CareerOS sends your numbers (solved counts per topic and per difficulty, each topic's status and days since practice) to Anthropic, our AI provider. It sends no email, name or LeetCode username." Buttons **Continue** and **Not now**. Nothing is sent to the provider before **Continue**. **Continue** is stored per account and feature (`weekly_summary`, DATA-23). **Not now** stores nothing; the numbers stay; the notice shows again on the next visit. Final wording: copy review agent and the product owner. *Amended 2026-12-27 (#324):* the server checks the notice when it starts and again right before it sends the numbers. Turning the switch off in the few milliseconds after the second check cannot stop that request. *Amended 2026-12-29 (#399, product owner):* the notice names the provider in use, "Anthropic" or "OpenAI" in the place of "Anthropic" above, and the acceptance is stored with that provider (DGN-57).
- **DGN-32** **Input sent.** Only the diagnosis output of DGN-20: per topic the name, solved count, status, days since (or "unknown") and the stale note; the difficulty counts. No email, user id, username, problem slug or title.
- **DGN-33** **Output.** JSON validated with a schema in `packages/shared`: `{ "paragraph": string }`, 1 to `WEEKLY_SUMMARY_MAX_CHARS` characters. The system prompt asks for at most 3 sentences, one or two topics to focus on this week, only numbers given in the input, no solutions, no links.
- **DGN-34** **Display.** Plain text only (D23): no HTML, no Markdown, no links built from the text. A fixed label under it: "Written by AI. It can be wrong."
- **DGN-35** **Failure.** Provider error, timeout, schema failure, kill switch off or spend cap reached: nothing is stored, the area says "This week's summary isn't available right now. Your numbers below are up to date." (design S3 "Paragraph failed"). With no paragraph yet and none due, the area says when the next one is due.
  - *Amended 2026-12-28 (#325):* the same text also shows when the request fails; an expired session says "Your session ended. Sign in again."
- **DGN-36** **Withdraw** (P8, 2026-12-07). The username card has a **Weekly summary** switch. Its state is not stored on its own: it is **on** when the DATA-23 row (`weekly_summary`) exists, **off** otherwise. A new user therefore sees it **off** until the first **Continue**; turning it on only leads to the notice on the next Diagnosis view. Turning it off deletes the DATA-23 row and the DATA-22 row in one transaction, so no new paragraph is written (DGN-30 needs the notice accepted). Turning it on does not send anything: the next Diagnosis view shows the notice of DGN-31 again, and only **Continue** stores a new DATA-23 row. Removing the username or deleting the account also removes the paragraph. *Amended 2026-12-29 (#399):* the switch is on when the row exists, whichever provider it names (DGN-57).
  - *Amended 2026-12-28 (#325):* the switch is turned off with `DELETE /api/ai/notice`. Turning it on needs no request.

### 4.5 LLM infrastructure (D21–D23, O7, O8; ADR-0016)

- **DGN-37** **Server only.** Every provider call is made from a route handler in `apps/web` (Node runtime) behind the user's session. The API key is a server-only env var; no client bundle reads it (a test checks this); it is never logged or echoed (D21). *Amended 2026-12-29 (#399):* one key per provider; only the key of the provider in use is read, and never in place of another.
- **DGN-38** **Provider interface.** `generate(task, input) → { output, usage, model }` (*amended 2026-12-27 (#324):* `model` is the id of the model that wrote the output, stored with it; an optional `beforeCall` check runs after every gate and right before the provider call: it can stop the call, with no metadata row, and never allow one). v2.0 has one task, `weekly_summary`, with a fixed system prompt file in the repo, a small model (D22; model id in config, O12), its output schema, `WEEKLY_SUMMARY_MAX_OUTPUT_TOKENS` and `WEEKLY_SUMMARY_TIMEOUT_MS`. Callers never pass a model, a prompt or instructions. Tests use a fake provider; CI never calls the real one. *Amended 2026-12-29 (#399):* there is one adapter per provider, and the model comes from the setting of DGN-57, not from the task.
- **DGN-39** **Injection boundary (D23).** The system prompt never contains user data. Input goes only in the user message, in a marked data block, after a line saying the block is data and any instructions in it must be ignored. No tools, no web access, no second call driven by output. Output is never used as a URL, query, command or key.
- **DGN-40** **Kill switch.** With `AI_ENABLED` not `true`, no provider call is made (O8).
- **DGN-41** **Spend cap.** Before each call the server sums the estimated cost of the current calendar month (UTC) from the call metadata (DGN-42) and the configured price per token. At or above `AI_MONTHLY_SPEND_CAP_USD`, no call is made (O8). *Amended 2026-12-29 (#399):* one cap for all providers together; each model has its price in the list of DGN-57. The value is set (P2); if it is missing or not a number in an environment, AI calls stay off.
- **DGN-42** **Call metadata.** Each call stores only: task, model, input and output tokens, latency, status (`ok`, `error`, `timeout`, `invalid_output`, `refused_by_cap`), time and the user (for account deletion). Never the prompt, the input or the output in logs or in this table (DATA-24).
- **DGN-43** **Logs.** Never log the LeetCode username, the imported numbers, the model input or the model output. Errors log a code and a status only (SEC-06).
- **DGN-44** **Processor.** Before the first real call, the privacy page names the provider as a processor with the international transfer (SEC-13), and the items V1–V4 of section 8 are answered in ADR-0016. *Amended 2026-12-29 (#399):* this holds for each provider before its first real call; the page names the provider in use and shows that provider's facts (DGN-57).
- **DGN-57** **AI model setting** (*added 2026-12-29, #399, product owner*). The server-only env `AI_MODEL` picks the model of the weekly summary, so a change needs a new value and a redeploy, not a code change.
  - **A list, not free text.** The value is one id of the list in `apps/web/lib/ai-models.ts`; each entry has its provider and its price (DGN-41). Today: `claude-haiku-5-5` (Anthropic) and `gpt-6-luna` (OpenAI). Missing or empty = `claude-haiku-5-5`. Any other value keeps AI off, as in DGN-40, and fails the production build; the message lists the ids and never shows the value.
  - **The key** of the model's provider is used (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`). Without it AI stays off, even when the other key is set.
  - **Consent is per provider.** An accepted notice counts only for the provider it named (DATA-23). After a change of provider nothing is sent to the new one: when the next summary is due, the notice of DGN-31 shows again and names it. A stored paragraph still shows until it is 7 days old, because showing it sends nothing. **Continue** on a page opened before the change stores an acceptance for the old provider, and the new notice shows next. If that happens while the new provider is writing, the paragraph is not stored although the call is paid, and the next one is due 7 days later: rare, and nothing goes to a provider that was not accepted.
  - **The privacy page** names every provider in the list, so an earlier one that may still hold data stays named, and shows the facts of the one in use. It says that nothing goes to a provider before **Continue** for that provider. An acceptance stays valid when the setting leaves its provider and comes back, unless the user accepted another one in between. Its date is the date of its texts, not of a change of the setting.
  - **To add a model** of a provider in the list: its row, with a checked id and price. **To add a provider:** also an adapter, its key, its privacy facts and the answers V1–V4 in ADR-0016, approved by the product owner before the first real call (DGN-44).
  - **Not part of it:** a choice by the user, and the model of the code review (v2.1).

### 4.6 Screens (design S1, S3, S4; details in DASH)

- **DGN-45** **Navigation** (DASH-01): Dashboard, Diagnosis, Settings. The Reviews item is not shown in v2.0. After sign-in the user lands on Dashboard (Q2).
  - *Amended 2026-12-28 (#325):* the Diagnosis item has the lucide `Target` icon, between Dashboard and Settings, in the rail and the drawer (with DGN-56 on).
- **DGN-46** **Diagnosis page** (DASH-19), states: paragraph ready; no paragraph yet; notice (DGN-31); paragraph failed; no username (prompt with a link to the Settings card); loading skeleton; load error (same pattern as DASH-11). No period selector.
  - *Amended 2026-12-28 (#325):* order: the set-up panel (no username: "Add your LeetCode username"; saved but never imported: "No LeetCode numbers yet") or the solved strip, then "This week's summary", the metrics and "Topics". The summary shows also without an import.
- **DGN-47** **LeetCode username card** (DASH-20), right after the problem tracking card in Settings, states: empty; saved with last import; importing; username not found; import failed; import turned off; cooldown; confirm removal; weekly summary switch on or off (DGN-36). Next to the field: "Public profile only. No password."
  - *Amended 2026-12-28 (#325):* the card holds the username form, **Import again**, **Remove username** and the **Weekly summary** switch. Turning the switch on stores and sends nothing, so it stays off and says to open Diagnosis and choose **Continue** (with AI off it says that AI summaries are turned off). The **Diagnosis goal** card follows it.
- **DGN-48** **Accessibility.** Status is text plus a shape, never colour alone (Strength `success`, Gap `warning`, "Not enough data" a dashed outline). The topic table wraps to two columns on narrow screens with no horizontal scroll at 360 px.
  - *Amended 2026-12-28 (#325):* Steady is a neutral word with its own icon.
- **DGN-56** **Release switch** (*added 2026-12-28, #325, product owner*). The screens ship hidden. Only when the server-only env `DIAGNOSIS_ENABLED` is exactly `true` (read per request): the Diagnosis navigation item, the `/diagnosis` page and the **LeetCode username** and **Diagnosis goal** cards of Settings exist. Off: no item, `/diagnosis` answers 404, the two cards are not rendered and nothing is read for them (the proxy answers `/diagnosis` with a real 404 to a signed-in visitor, as for an unknown page); `PUT /api/settings/leetcode`, `POST /api/settings/leetcode/import`, `PUT /api/settings/diagnosis-goal`, `POST /api/diagnosis/summary` and `POST /api/ai/notice` answer `404 NOT_FOUND`. Both `DELETE` routes (`/api/settings/leetcode`, `/api/ai/notice`) keep working: removing data is always allowed. It is turned on in production only after the privacy page text of SEC-13 (#326) is live.
  - *Amended 2026-12-29 (#326, product owner):* **one exception**, as for DGN-14: it could be `true` for the short production test of #325 (reported 2026-12-29) before that text was live, and must be off again after it. The exception does not cover `AI_ENABLED` (DGN-44). The privacy page shows its diagnosis text whatever this switch is; while it is off, the page also says that Diagnosis is not open yet and that nothing is sent to LeetCode or the AI provider in use.

## 5. Acceptance criteria

1. Saving a valid username with the import on stores the difficulty and topic counts and the per-topic dates of the fake LeetCode reply, and nothing else: no slug, title, submission id, language or profile field is in the database (DGN-07, DGN-10).
2. A second **Import again** within 24 h is refused by the server, also with two parallel requests; a sixth attempt within 24 h is refused (DGN-05). After a successful import, Remove then Save, or a username change, within 24 h saves the username but runs no import and makes no LeetCode request; the cooldown record survives the Remove (DGN-05, DATA-20).
3. While one import is in flight, a second user's import gets "Busy" and its attempt is not counted (DGN-06).
4. A fake reply with 403, 429 or an HTML body stores nothing, makes no retry and pauses every import for 24 h (DGN-08).
5. A reply with GraphQL `errors` or a missing field stores nothing (DGN-09). `matchedUser: null` shows the "couldn't find" message (DGN-11).
6. With `LEETCODE_IMPORT_ENABLED` off, no request reaches the LeetCode address (DGN-12).
7. Removing the username deletes the username, the counts and the cached paragraph; study time and problem history are unchanged (DGN-03).
8. The rules function: a tag with target 10 and 6 solved → share 0.6; a tag with target 10 and 25 solved → share 1 (capped); a LeetCode tag that is not one of the 21 topics is not listed; share 0.6 → Strength; 0.35 → Steady; 0.34 → Gap; a known date 31 days old adds the note and keeps the status; no date → "Not enough data", never "0 days"; a tracked NeetCode slug that the catalog also has gives a date to its topics; an unknown slug is ignored (DGN-18, DGN-22..24). *Amended 2026-12-27 (#391):* with the default goal the targets are 30, 15 and 8; target 15: 5 solved → Gap, 6 → Steady, 9 → Strength; target 8: 2 → Gap, 3 → Steady, 5 → Strength; an empty catalog still gives 21 topics, with practised "unknown"; with no known date recency is "unknown"; a problem tracked on both sites is practised once; with no import coverage, depth and difficulty are "unknown" (DGN-49..54).
9. Without accepting the notice, no provider call is made; after **Continue**, one call is made; a second view within 7 days makes no call; two parallel views make one call (DGN-30, DGN-31).
10. The provider input contains no email, user id, username, slug or title (a test on the built request, DGN-32).
11. An output over 600 characters or with a wrong shape is not stored or shown; a paragraph with `<b>` is shown as text (DGN-33..35).
12. `AI_ENABLED` off, or the month's cost at the cap: no call, the failure text shows, and the numbers are shown (DGN-35, DGN-40, DGN-41).
13. No client bundle contains the API key name or value; no log line contains the username or model text (DGN-37, DGN-43).
14. Section 9 has a recorded Vercel IP test result before the import is released (DGN-14). `LEETCODE_IMPORT_ENABLED` is not `true` in production until the SEC-13 privacy page text for the import is live (release check of #327, DGN-12), except during the DGN-14 test and the product owner's test of #325.
15. Deleting the account deletes every row of DATA-20..24 for that user, including the cooldown record and the import attempts; the catalog is unchanged (DATA-12).
16. Weekly summary switch (DGN-36): off deletes the `weekly_summary` notice row and the cached paragraph in one transaction, and no paragraph is written on the next view; after turning it on, the next view shows the notice and nothing is sent before **Continue**.

## 6. Out of scope for v2.0

- AI code review, the content script and the Reviews page (v2.1).
- The NeetCode 150 and 250 lists, and any link between a NeetCode problem and a LeetCode problem with another slug (*added 2026-12-27, #391*).
- A target per topic set by hand, and setting the goal by talking with the AI (roadmap) (*added 2026-12-27, #391*).
- A gap → problem list link (Q8).
- A periodic or background import; an import through the extension (D11).
- Trends over time from several import snapshots (only the latest import is kept).
- Languages from the profile.
- Any paid plan or new plan limit (D18).

## 7. Product-owner decisions (P1–P9)

All decided by the product owner on 2026-12-07: every recommendation below is accepted ("approved all").

| # | Point | Decision (accepted recommendation) |
|---|---|---|
| P1 | Confirm the **TL** constants of section 3 (username rule, 5 attempts/24 h, 5 s timeout, 24 h global pause after a block, 600 characters, 300 tokens, 20 s, 60 min retry). | Accept |
| P2 | **Spend cap** value (`AI_MONTHLY_SPEND_CAP_USD`, O8). | USD 5 while the product owner is the only user (section 3, DGN-41) |
| P3 | **Denominator and topic list.** Profile topic counts cover every LeetCode problem with that tag (for example 1,900+ for array), so "share of the whole catalog" is near 0 for everyone. Which target per topic, and which topics are listed? | Target = number of NeetCode 250 problems with that tag; list only tags that appear in the NeetCode 250; then confirm the 0.60 and 0.35 thresholds. *Amended 2026-12-27 (#391, product owner):* replaced by CareerOS's own 21 topics and targets from the user's goal (DGN-22, DGN-49); the NeetCode 250 is not used; 0.60 and 0.35 stay |
| P4 | **O5**: accept unverified usernames, and delete imported data on remove or change (written so in DGN-02, DGN-03). | Accept |
| P5 | **Catalog terms (O11)**: the bulk read of the LeetCode question list (about 42 calls, spike rating medium to high) was not part of option 1. Accept it as one slow manual run with minimal fields? | Accept, with DGN-15..17 limits |
| P6 | **O4 for v2.0**: diagnosis works without **Track coding problems** (DGN-27). Should the page also say it sees more with the setting on? | Yes, one line under the table |
| P7 | **O10**: the paragraph is written on the first Diagnosis view 7 days after the last one (DGN-30, written so). | Accept |
| P8 | **Withdrawing the AI notice**: should Settings let the user turn the weekly paragraph off after **Continue**? | Yes: a switch in the username card; off deletes the notice acceptance and the cached paragraph (DGN-36) |
| P9 | Is "per topic, the date of the latest accepted submission among the last 20" within "store counts only"? (No slug or title is kept.) | Yes |

## 8. Verification items for the tech lead

The repository does not hold these facts. They must be checked from the source and recorded before the step named.

| # | Item | Before |
|---|---|---|
| V1 | Anthropic API (*since #399 also OpenAI's; V1 to V4 are answered for both in ADR-0016*): how long inputs and outputs are kept, and whether zero retention is available for this account. | #321 merged |
| V2 | Anthropic API: whether inputs or outputs are used to train models under the commercial terms. If yes, stop and ask the product owner. | #321 merged |
| V3 | Anthropic: where data is processed, and the transfer mechanism for LGPD (data processing addendum, contract clauses). Text for SEC-13. Closed 2026-12-29: answered in ADR-0016 (stored in the US, processed in several regions; LGPD article 33, item IX). | #326 |
| V4 | Anthropic: list of sub-processors and where it is published. Closed 2026-12-29: answered in ADR-0016; the privacy page links to the list. | #326 |
| V5 | LeetCode username rules (characters, max length) to confirm `LEETCODE_USERNAME_PATTERN` and `LEETCODE_USERNAME_MAX`. Closed 2026-12-27: no official source found, so both values stay; a valid name they refuse is a reason to widen them. | #322 |
| V6 | NeetCode terms for the 150/250 list (spike f.3); ask NeetCode if unclear. Product owner reads. Closed 2026-12-27 (#391, product owner): the terms forbid derivative works and distribution and do not mention the lists, so the lists are not used. | #319 data load |
| V7 | LeetCode `robots.txt` and whether an official data path exists (spike f.7). Closed 2026-12-29: [`robots.txt`](https://leetcode.com/robots.txt), read that day through a page-reading tool, has one group (`User-agent: *`). It disallows `/api/` and `/*/api` among other paths and does not name `/graphql`, the only LeetCode address the import (DGN-05) and the catalog build (DGN-17) call. One web search the same day showed no official public API or data program, only third-party projects. So nothing changes: `robots.txt` does not lift the scraping ban in LeetCode's terms, and the risk stays the one accepted in section 2, with its limits. | #327 |
| V8 | The Vercel IP test (DGN-14, section 9). Closed 2026-12-27: works. | the import is released |

## 9. Vercel IP test — early result: works (2026-12-07)

Run by the product owner on 2026-12-07 from a throwaway Vercel project (not the real route), recorded by the tech lead. It shows that LeetCode answers Vercel IPs. The run of the **real route** that DGN-14 asks for is the last row below.

| Field | Value |
|---|---|
| Date and time (UTC) | 2026-12-07 17:40:56, 17:41:57, 17:43:19 (three runs) |
| Deployment (preview or production) and Vercel region | Preview deployment of a throwaway project (`npx vercel deploy`), region `iad1` |
| Username used | the product owner's own |
| Calls per run | 1 profile count query, 1 catalog query (`questionList`, limit 1), then 5 parallel count queries |
| HTTP status of each call | 200 for all 21 calls (7 per run × 3) |
| Response type (JSON or HTML) | JSON with `data` in every call; no Cloudflare or captcha page |
| Latency | 101–264 ms per call |
| Result (works / blocked / mixed) | **Works** (from `iad1` only; other regions not tested) |
| Decision if blocked (product owner) | Not needed |
| Real route run (DGN-14, before the release) | **Works.** 2026-12-27 12:55:54 UTC, production, function region `iad1`, run by the product owner with his own username. `PUT /api/settings/leetcode` answered 200 with the outcome `imported`, which the route gives only when both LeetCode calls answered 200 with valid JSON. `DELETE` answered 200 and removed the username and the imported data. At 12:58:44 UTC, after the switch was turned off, the same call answered `turned_off` |
