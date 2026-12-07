# Spike 0006 — How does the submission result appear on LeetCode and NeetCode, and how can the code be read?

Issue #317 (S2) · Spec [v2 discovery](../../../specs/v2/00-discovery.md) (D26, O9, O13) · ADR [0017](../../adr/0017-content-script-host-permissions.md) · Date: 2026-12-07 · Result: **status, language and runtime are readable on both sites; LeetCode code is readable only from the page world; NeetCode code is not yet proven; both sites return failed test data (privacy risk); one run only, so stability is not measured**

## Question

D26 S2: how does the submission result appear in the LeetCode and NeetCode DOM (or network), and how stable is it? O13: how can the extension read the code? O9: where does the problem text come from?

## Method

- Probe: [`spikes/submission-result/`](../../../spikes/submission-result/) (throwaway Chrome extension, ADR-0017 option 1 permission set, content scripts on `/problems/*`).
- The product owner ran it in Chrome on macOS, signed in himself, on 2026-12-07 (about 17:45 to 17:57 UTC).
- LeetCode: 3 submits (Accepted, Compile Error, Wrong Answer), plus one more Accepted. NeetCode: 2 submits (Wrong Answer, then Accepted), one problem, JavaScript.
- The tech lead sanitized the results. **The raw JSON files are not in the repo.** This report uses only that sanitized summary.
- **One run, one browser, one account, one language per site.** Anything beyond that is untested.

## (f) Privacy findings (read this first)

1. **Both sites return failed test data.** On Wrong Answer, the LeetCode check response carries the test input, the expected output and the user's output. NeetCode's execute call carries the last test case input, expected output, user output and user logs. This is test data. **Never store it.**
2. **NeetCode page calls carry account data.** Some calls carry the email, the display name and a payment customer id. The problem metadata call on page load also returns the user's past submissions with their code.
3. **The first probe version leaked data.** It saved container text, which held the display name and the code. A NeetCode storage key name held an account id. Both were fixed in the probe (commits after `fbb4adf`). The raw JSON exports were **not committed**.
4. Conclusion: the product owner's raw data and the first exports are not part of the record. The lesson for the build is below.

**Rules for the build (proposed for the v2.1 spec):**

- Read an **allow-list of result fields only**: status, language, runtime, and the test counts. Nothing else from a response or a page.
- **Never read account calls** (the Firebase and callable calls on NeetCode, and the problem metadata call that holds past code).
- **Never store test input, expected output, user output or logs**, even in logs or error reports.
- Never store code unless a later spec allows it. Send it to the review only after a click that the isolated script has checked as trusted, and drop it after use (ADR-0017).
- Never read the container text around a result. Read the status node only.
- Do not copy key names, ids or storage keys that hold account data into logs, analytics or tests.

## (a) Where status, language and runtime appear

### LeetCode

**Network.** Detectable from the page's own calls:

- `POST /problems/<slug>/submit/` returns `{ submission_id }`.
- Then the page polls `GET /submissions/detail/<id>/v2/check/` about every 0.5 to 1 s. The `state` goes PENDING, COMPILING, SUCCESS.
- The final response has: `status_code` (10 Accepted, 11 Wrong Answer, 20 Compile Error), `status_msg`, `lang`, `pretty_lang`, `status_runtime`, `status_memory`, `memory`, `total_correct`, `total_testcases`, `question_id`, `submission_id`, `finished`, `run_success`, and percentiles.
- Wrong Answer adds test data fields (see privacy). Compile Error adds `compile_error` and `full_compile_error` (compiler text; not stored).
- No GraphQL call was part of the submit flow.

**DOM.** The result shows 3.5 to 4.5 s after the click.

- Accepted: `span[data-e2e-locator="submission-result"]`. Errors: `span[data-e2e-locator="console-result"]`.
- A visually hidden live region, `div.sr-only[role="status"]` under `#__next`, reads "Submission finished: Accepted, N / N testcases passed" (or "Wrong Answer, X / N testcases passed").
- The submissions list items: `a[data-e2e-locator="submission-list-item"]`.
- Other matches on the page are noise (tab labels, problem stats).
- The DOM records give status and the test counts. They did **not** record language or runtime in the DOM. Those came from the network response. Whether the DOM shows them in a stable place is not recorded here.

### NeetCode

**Network.** One synchronous call per submit, no polling:

- `POST /api/executeCodeFunctionHttp` took 1.2 to 1.7 s. It returns a Judge0-like shape: `data.status.id`, `data.status.description`, `data.time`, `data.memory`, `data.test_case_count`, `data.correct_test_case_count`, `data.language_id`, `data.submissionIndex`, and `data.distribution` (on Accepted).
- Wrong Answer adds `data.last_executed_test_case` (test data; never store).

**DOM.** The result appeared 1.2 to 1.7 s after the click. The app is Angular (`app-root`, `app-*` components).

- Console: `app-output-tab p.submission-result-accepted` or `p.submission-result-wrong`, and `p.test-case-count` (text like "Passed test cases: N / N").
- Submissions tab: `h1.submission-status-title.submission-result-accepted` or `.submission-result-wrong`, with Memory and Time in the header.
- The language is not recorded in the DOM results above. It is in the network response (`data.language_id`, an id, not a name).

### How to detect: network or DOM

| | Network | DOM |
|---|---|---|
| Fields | All of status, language, runtime, memory, counts | Status and counts; runtime on NeetCode's Submissions tab header |
| Read from an extension | Needs a page-world wrapper of `fetch`/`XHR` (MV3 content scripts cannot read response bodies, and `webRequest` cannot read response bodies either, though it can read request bodies; `webRequest` is excluded by ADR-0017 option 3 anyway) | A normal content script can read it |
| Risk | The same responses carry test data and, on NeetCode, past code | Small surface; only the status node is read |

Proposal: **detect the result in the DOM** (small surface, no body reading), and take language from the editor or page state if it can be read safely. If the product needs exact runtime and language every time, a network wrapper is the only proven source, and it must keep to the allow-list in (f). This is a product owner choice (open item 3).

### Stability

| | LeetCode | NeetCode |
|---|---|---|
| Hooks | `data-e2e-locator` attributes (made for tests) and an accessibility live region (`role="status"`) | Class names only (`submission-result-accepted`, `submission-result-wrong`); no `data-e2e` or `data-testid` on the result |
| Expected stability | Better. Test hooks and ARIA roles tend to last longer than styling classes. This is an expectation, not a measurement | Lower. Class names in an Angular app can change with a redesign |

**How often the markup changed is not knowable from one run.** We have one day, one browser and one account. To measure it we would need repeated runs over weeks (for example a scheduled check). The build must fail quietly (no button, no read) when a selector does not match, as ADR-0017 requires.

## (b) How code can be read on click (O13)

**LeetCode.**

- A global `monaco` exists in the **page (MAIN) world**, with 2 editors. The code model had 323 to 402 characters, so `monaco.editor.getModels()` returns the code.
- **An isolated-world content script cannot read it.** The isolated world does not see the page's JavaScript globals. Only a script in the MAIN world can.
- `localStorage` key `qd_solve_session:<slug>` is 114 characters. It is probably session metadata, not code (unverified). An IndexedDB database named `LeetCode-problems` exists (not inspected).

**NeetCode.**

- Monaco editors are in the DOM (4), but there is **no global `monaco`** in the page world. So the Monaco route does not work here as it does on LeetCode.
- Candidate 1: localStorage `<slug>_<lang>_tabs` (about 450 characters). It likely holds the editor code (**unverified**: we recorded only its length).
- Candidate 2: the body of the `executeCodeFunctionHttp` request holds the submitted code. Reading it needs a page-world wrapper of `fetch`/`XHR` (the same cost as above).
- Not tried: reading the visible editor text from the DOM. Monaco renders only the visible lines, so it can miss code, and we have no data on it.

**Recommendation for O13.**

- LeetCode: read the code on the user's click with a **minimal page-world (MAIN) script** that returns the editor text to the isolated script by a message. This is the only proven route.
- NeetCode: do not decide yet. Add a follow-up probe that checks whether the `<slug>_<lang>_tabs` value is the code (compare with the editor on the same page, with the user's own consent, and export only a yes or no, never the text). If it is, an isolated script can read it, because `localStorage` is shared by both worlds of the same origin (expected from how Chrome works; not tested here). If it is not, the fallback is a `fetch` wrapper on the submit call, or no code review on NeetCode in v2.1.
- Fallback for both sites: the user pastes the code into the dashboard (ADR-0017 option 4).

**What it means for ADR-0017.**

- The ADR says "default: the isolated world", and allows a minimal page-world script only if S2 shows it is needed. **S2 shows it is needed for LeetCode.** The ADR should be updated (after the product owner agrees) to say: isolated world for result detection and the button; one minimal MAIN-world script on LeetCode that only reads the editor text when asked by the isolated script after a trusted click (see the trust note below).
- The `content_scripts` entry for the MAIN world needs `"world": "MAIN"` (Chrome 111 or newer, as the probe used). It adds no new permission. The permission set in option 1 stays the same.
- **Trust note (proposal).** A MAIN-world script cannot enforce "trusted click". Only the isolated script can check `event.isTrusted`. The page can fake requests to the MAIN script, fake its replies, or grab a transferred `MessagePort`. So the isolated script must start every read, validate the reply shape, and treat the returned code as untrusted input (D20 size limit, prompt-injection framing in the review prompt).
- **Trade-off (privacy and security).** A page-world script runs in the **same JavaScript context as the page**. The page can see and change what the script does, can see its functions and can try to call or override them. Anything the script returns may be read by page code if it uses page events or globals. Keep it tiny, with no secrets, no tokens and no calls to our API. Use a one-time message channel that the isolated script opens on the click: it limits exposure but is not private, because the page can see or take the port. Never keep the code in a page global. The service worker must still validate everything (code at most 20 KB, D20), as the ADR says, because the page is untrusted.

## (c) Where a button can go next to the result

- LeetCode: next to `span[data-e2e-locator="submission-result"]` (Accepted) or `span[data-e2e-locator="console-result"]` (errors), inside the result panel. The results panel also holds personal text, so the script must insert into the panel next to the node and **not read the panel text**.
- LeetCode also has `a[data-e2e-locator="submission-list-item"]` in the submissions list, a possible place for "Review last submission" later.
- NeetCode: next to `app-output-tab p.submission-result-accepted` or `p.submission-result-wrong` in the console, and next to `h1.submission-status-title` in the Submissions tab.
- Both are placements only. The probe recorded the parent path and the size of each node, but whether a shadow-root button looks right in the page, and survives the page re-rendering the panel (Angular and React replace nodes), was **not tested**. It needs a build-time check.

## (d) Install warnings (Chrome on macOS)

- **Main set** (ADR-0017 option 1: `alarms`, `idle`, `storage`, `tabs` and the 4 hosts). The warning text, as given:
  - "Read and change your data on a number of websites" (leetcode.com, neetcode.io, www.leetcode.com, and "Show all").
  - "Read your browsing history" (from `tabs`).
- **Variant** (`scripting` and the same hosts, no content scripts): **not confirmed.** The product owner reported "no warning", but the screenshot shows the variant loaded **unpacked** (Developer mode badge). Chrome shows no install dialog for unpacked extensions. So the record is: "no install dialog observed (unpacked load); not confirmed with a packed `.crx`".
- Chrome's documented behaviour is that host permissions alone trigger the "Read and change your data on ..." warning, so the same warning is **expected** for the variant. This is **unverified here**. Re-check as a follow-up (open item 5).
- Meaning for ADR-0017: the warning is the same for option 1 and for the variant, as far as we know. If that holds, the variant's only gain is that it can be optional, not that the text is softer.

## (e) Problem text (O9)

- LeetCode: `[data-track-load="description_content"]` had 744 characters, **but only while the Description tab is open**. It had 0 characters when the Submissions tab was open. After a submit, the page often shows the Submissions tab, so this node cannot be relied on at result time.
- NeetCode: `app-article` had 1251 characters. The problem metadata call also has `data.description`, but that call carries account data (see f), so do not intercept it.
- Meta description: always present on LeetCode (203 to 1130 characters) and 147 characters on NeetCode. It is a short summary, not the full statement.

**Recommendation for O9** (this agrees with the discovery's proposed answer: send title, slug, difficulty and catalog topics, and do not store statement text):

1. Default: send **title, slug, difficulty and catalog topics** from our own catalog (S1). No page text needed.
2. If the statement is wanted for a better review: read it **on click only**, from the page, in this order: LeetCode `[data-track-load="description_content"]` when the Description tab is open; NeetCode `app-article`; otherwise the meta description. If the node is empty, fall back to the meta description and tell the model the statement is partial.
3. **Do not store** statement text. It is the sites' content. Send it for the one review and drop it.
4. Never read the NeetCode problem metadata call.

## (g) Recommendation summary

- **Detect the result in the DOM.** LeetCode: `data-e2e-locator` nodes and the `role="status"` live region. NeetCode: the class-based nodes, accepting lower stability.
- **Allow-list fields only.** Status, language, runtime, counts. No test data, no account calls, no stored code.
- **O13:** LeetCode needs one minimal MAIN-world script, asked by the isolated script after a trusted click. NeetCode is open until the `<slug>_<lang>_tabs` check is done.
- **ADR-0017:** keep option 1 and the permission set. Update the "Which world" part: isolated world by default, one MAIN-world script on LeetCode for the editor text. Note the shared-context trade-off in the ADR.
- **O9:** title, slug, difficulty, topics by default; page text only on click, with the order in (e); never stored.
- **Stability:** LeetCode looks better (test hooks, ARIA). NeetCode relies on class names. The real change rate is unknown. Fail quietly when a selector does not match.
- **Scope:** one browser, one account, one problem on NeetCode, one language on each site.

## Open items for the product owner

1. **Agree the privacy rules in (f)** for the v2.1 spec (allow-list, no account calls, no stored test data or code).
2. **Approve a MAIN-world script on LeetCode** and the ADR-0017 update that records it (isolated by default, MAIN only for the editor text on click).
3. **Choose how language and runtime are read:** DOM only (smaller surface, may miss the fields) or a network wrapper (complete, but more exposure to test data and account data).
4. **NeetCode code reading:** approve a short follow-up probe for the `<slug>_<lang>_tabs` value (yes or no output only), or accept "no code review on NeetCode in v2.1" or the paste fallback.
5. **Re-check the install warning of the variant** with a packed `.crx` (or a clean profile), and record the exact text.
6. **Decide O9:** catalog data only, or page text on click as in (e).
7. **Decide whether to measure stability:** a scheduled check of the selectors over several weeks, or accept the risk and rely on quiet failure.
8. **More coverage if wanted:** other languages, other problems, a free account versus a paid one, and Firefox or other browsers were not tested.

## Sources

- Measurements: the tech lead's sanitized summary of the product owner's probe runs on 2026-12-07. The raw JSON stayed out of the repo.
- [Spike 0005 — LeetCode profile](0005-leetcode-profile.md) (report format, catalog).
- [ADR-0017](../../adr/0017-content-script-host-permissions.md) and the [v2 discovery](../../../specs/v2/00-discovery.md).
- Chrome's documented behaviour on host permission warnings and `world: "MAIN"` content scripts is cited from general knowledge of the Chrome extension docs; it was **not re-read in this session**.
