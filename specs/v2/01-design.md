# 01 — v2 design (journeys, critique, screens)

Status: **Proposed** · Owner: product owner · Issue: #315 · Branch: `315-v2-design`

This page is the design output asked for in D25 of the [v2 discovery](00-discovery.md). It is not the v2.0 spec. The product owner approves it first. Then the v2.0 spec (#318) takes it as input.

Prototype: [design/prototype.html](design/prototype.html). Open it in a browser. It is one file, with fake data, light and dark theme, and tabs for each screen.

Method: journey maps (current and future state), a design critique of the current dashboard, and a throwaway prototype. The critique is from reading the code of the dashboard page, its components and the settings page. The live app was not opened. The sidebar component was not read: its items (Dashboard, Settings) are assumed from the page titles.

## Facts this design relies on

- D7: day-one data is the user's public LeetCode username. NeetCode has no public profile.
- Spike result, 2026-12-07: the public profile gives solved counts per topic and per difficulty. It gives only the **last 20 accepted problems**. So a date for "days since" exists only for those 20, plus problems tracked by the extension. For other topics the date is **unknown**.
- D9: diagnosis is numbers and rules, plus one short AI paragraph, at most once a week, cached.
- D12 to D15: the code is sent only on a click. Accepted gives a full review. Wrong Answer or Time Limit Exceeded gives a hint that never shows the solution.
- D18, D19: reviews are free up to 10 per month. At the limit the button says "Monthly limit reached, resets on &lt;date&gt;". No paid plan is mentioned.
- D23: AI text is data. The dashboard never renders it as HTML.

## (a) Journey maps

Persona: the product owner, a software engineer who prepares for interviews. He studies 1h 45m to 2h almost every day. His problem is focus: he does not know where to spend the time. One persona, one scenario per map. Both maps are **future state**. The current state is v1: time only, no topics.

### Journey 1: LeetCode username to weekly diagnosis (D7, D9)

```mermaid
journey
  title Journey 1: from username to weekly diagnosis
  section Set up
    Opens Settings: 3: User
    Types public LeetCode username: 4: User
    Waits for the import: 2: User
  section First look
    Opens Diagnosis: 4: User
    Reads strengths and gaps: 5: User
    Meets topics with no date: 2: User
  section Each week
    Opens Diagnosis the next week: 4: User
    Reads the weekly paragraph: 5: User
    Picks the next topic to study: 5: User
```

| Phase | Goal | Actions | Touchpoint | Thinking | Feeling | Pain point | Opportunity |
|---|---|---|---|---|---|---|---|
| 1. Set up | Give CareerOS my history | Opens Settings. Types the username. Saves | Settings, "LeetCode username" card | Is it safe to share my username? Why do you not need my password? | Hesitant, then relieved | Not knowing what is read | Say what is read and what is not. Say "public profile, no password" next to the field |
| 2. Import | See that it worked | Waits. Sees the result | Same card | Did it work? How many problems did you find? | Impatient | Waiting without status. Errors: username not found, profile private | Show the status and the count. Give a next step for each error |
| 3. First look | Know where I am weak | Opens Diagnosis. Reads topics | Diagnosis screen | Which topics are gaps? Is this number right? | Curious, then surprised | Topics with no date look like "never practiced" | Show "Not enough data" and say why. Never show 0 days |
| 4. Weekly read | Get one clear suggestion | Opens Diagnosis a week later (timing not decided, O10). Reads the paragraph | Diagnosis, "This week's summary" | What should I do this week? Can I trust this text? | Focused | No paragraph yet, or the AI call failed | Show the numbers first. The paragraph is a bonus. Fallback text on failure |
| 5. Decide | Choose a topic and study | Goes to LeetCode or NeetCode | External site | Which problem is next? | Motivated | Diagnosis does not link to a problem | Out of v2.0. See question Q8 |

**Moments of truth.** (1) First look at Diagnosis: if it feels wrong, trust is gone. Honest "not enough data" protects it. (2) The first weekly paragraph: it must be short, concrete and match the numbers.

**Expectation gap.** The user expects "days since" for every topic. The import cannot give it. The design resets that expectation on screen: "Your public LeetCode profile shows only your last 20 accepted problems."

**Time.** Setup happens once. The paragraph is weekly. The exact timing is not decided (O10). The numbers are always current.

### Journey 2: submission to "Review with AI" to review card (D12 to D15)

```mermaid
journey
  title Journey 2: from submission to review card
  section Submit
    Submits a solution on LeetCode: 3: User
    Sees the result: 4: User
  section Ask
    Sees Review with AI next to the result: 4: User
    Clicks the button: 4: User
    Waits for the review: 2: User
  section Read
    Review opens in the dashboard: 4: User
    Reads pattern and complexity: 5: User
    Reads what to say in the interview: 5: User
  section Limit
    Reaches 10 reviews in a month: 2: User
    Sees the reset date: 3: User
```

| Phase | Goal | Actions | Touchpoint | Thinking | Feeling | Pain point | Opportunity |
|---|---|---|---|---|---|---|---|
| 1. Submit | Know if my code works | Submits. Reads the result | LeetCode or NeetCode | — | Tense | — | None. The site owns this moment |
| 2. Ask | Get feedback on my code | Clicks "Review with AI". Or uses "Review last submission" in the popup | Injected button. Popup fallback | Is my code sent now? Does it count against a limit? | Cautious | Fear that code is sent without a click | Button text says what happens. Under it: "Sends your code to be reviewed. 7 of 10 reviews left this month." |
| 3. Wait | See progress | Waits in a new dashboard tab | Review page, loading state | Is it stuck? | Impatient | A long wait with no status | Show a loading state in the new tab at once. Time out with a retry |
| 4a. Read, Accepted | Learn how to improve | Reads pattern, complexity, cleaner approach, interview line, score | Review card, full mode | Is the score fair? Can I say this in an interview? | Proud, then curious | AI text may be wrong | Label "Written by AI. It can be wrong." Render as plain text |
| 4b. Read, Wrong Answer or TLE | Find my bug without the answer | Reads the hint | Review card, hint mode | Why is it wrong? | Stuck, then helped | A hint that gives the solution takes away the learning | The card points to the place and asks a question. No code, no fix, no score |
| 5. Limit | Know what to do | Clicks the button at the limit | Button, popup, Reviews page | When can I review again? | Mildly annoyed | A vague "limit" message | Disabled button: "Monthly limit reached, resets on Jan 1, 2027". No upsell. Saved reviews stay readable |

**Moments of truth.** (1) The click on "Review with AI": the user must know this is the moment code leaves the browser (D12). (2) The first hint: if it gives the answer, the mentor idea fails (D14).

**Recovery moments.** Provider error: "Couldn't write the review. This did not count against your 10 reviews." (matches the O2 recommendation; not decided.) Schema failure: same text.

## (b) Design critique of the current dashboard

Context: a returning user opens the dashboard daily to see how much he studied. Posture: sovereign for reading, but short visits. Reviewed from code, against Nielsen's heuristics and the [design system](../../docs/design-system.md). Severity uses the 0 to 4 scale.

### What to keep

| Keep | Why (principle) |
|---|---|
| Three summary cards (today, period, top site), one big number each | The answer is visible in 5 seconds (visual hierarchy, H8) |
| Page title in the header, one `h1` per page, cards use `h2` | Orientation and screen-reader outline (H1, design-system conventions) |
| Charts with a text equivalent (hidden list, legend) | Colour is never the only signal (accessibility rule EXT-UI-09) |
| Skeleton, empty, and error states, each with a next step | Status and recovery (H1, H9). Reuse this pattern for every new screen |
| Time-zone gate and the UTC hint | Honest data. Keep as is |
| Problems card with the last-day column | Gives per-problem time. Diagnosis builds on it, so it stays |
| One-time announcement with Dismiss | Good model for the "Add your LeetCode username" prompt |
| Period selector as links, URL is the state | Shareable and back-button safe (H3) |
| Token-only styling, `tabular-nums` for numbers | Consistency (H4) |

### What changes with the new navigation

| # | Finding | Principle | Severity | Recommendation |
|---|---|---|---|---|
| 1 | The app has one place for data (Dashboard) and one for setup (Settings). Diagnosis and reviews have no home. | Mental model, H4 | 3 | Sidebar with four items: Dashboard, Diagnosis, Reviews (v2.1), Settings. Three data pages, each answers one question: "How much did I study?", "What should I study?", "What did the AI say about my code?" |
| 2 | The period selector sits in the page header and is built for time views. A global header control would be wrong on Diagnosis. | Consistency, H4 | 2 | Keep the selector only on Dashboard. Diagnosis shows "now" plus a weekly paragraph. No period |
| 3 | The "Problems" card (time per problem) and the new topic table both talk about problems. Users may mix them. | Mental model, H2 | 2 | Keep names apart. Dashboard: "Coding problems" (time). Diagnosis: "Topics" (solved counts, days since). Link between them in v2.0 only if cheap |
| 4 | The dashboard has no place to say "data freshness". The imported profile can be stale. | H1, visibility of status | 3 | Diagnosis header shows "Profile imported Dec 7, 2026". Settings card shows the last import |
| 5 | The user may not know why a topic has no date. | H9, expectation gap | 4 | Show "Not enough data" and one line why, on the screen and not only in docs. Never show "0 days" or leave the cell blank |
| 6 | The settings page is a stack of cards, each `max-w-3xl`. A new card fits, but "Problem tracking" and "LeetCode username" are close in meaning. | Proximity, H2 | 2 | Put "LeetCode username" right after "Problem tracking". Copy says one is read from the page by the extension, the other from the public profile |
| 7 | "Remove username" must delete imported data (O5 recommendation). An easy click on a red button would lose data. | H5, error prevention | 3 | Red text button, then a confirm step that says what is deleted. Study time stays |
| 8 | The review page opens in a new tab (D13). Without a loading state, it looks broken. | H1, Doherty threshold | 3 | Loading state at once. Then the card |
| 9 | AI text in cards can look like product fact. | Responsible content | 3 | A fixed label: "Written by AI. It can be wrong." Plain text only (D23) |
| 10 | The Reviews item exists only if the extension version that sends code is live. A visible item with nothing behind it is a dead end. | H3, Jakob's law | 2 | Hide the item until the version gate (ENV-05c) says live. The prototype has a switch for this |
| 11 | On narrow screens, a sidebar with four items is fine, but the topic table has four columns. | Responsive layout | 2 | At small widths the row wraps to two columns. Check at implementation |

### Copy check (from the [voice](../../docs/marketing/voice.md))

- Sentence case, no exclamation marks, no emoji. Short sentences.
- Exact over adjectives: "4 of 38 solved", "34 days ago".
- The voice guide says to avoid "AI-powered". The UI says "Written by AI" and "Review with AI" (the latter is the name from D13). It does not praise the AI.
- Errors say what to do next. No blame ("We couldn't find this username").
- One conflict to flag: the voice page lists "Not what it is: question bank, coach". Diagnosis and reviews are closer to a mentor. Marketing copy for v2 needs a product-owner decision. Not in scope here.

## (c) Screen list

All screens are in the [prototype](design/prototype.html). The tab number is the prototype tab.

| # | Screen | Release | Prototype tab | States |
|---|---|---|---|---|
| S1 | Navigation (sidebar) | v2.0 | 1 Navigation | Reviews item hidden (v2.0, or v2.1 not live) · Reviews item shown (v2.1 live) · active item has `aria-current="page"` |
| S2 | Dashboard | existing | 1 Navigation (frame) | Unchanged. Existing skeleton, empty, error states |
| S3 | Diagnosis | v2.0 | 2 Diagnosis | Paragraph ready · No paragraph yet · Paragraph failed · No username · Loading skeleton · Load error (reuse `LoadError`). Per topic: Strength, Steady, Gap, Not enough data |
| S4 | LeetCode username (Settings card) | v2.0 | 3 LeetCode username | Empty · Saved with last import · Importing · Username not found · Profile private · Import failed, retry · Confirm removal |
| S5 | Review card, full mode | v2.1 | 4 Review card | Loading · Ready · Failed (no count against the limit) |
| S6 | Review card, hint mode | v2.1 | 4 Review card (hint) | Same states as S5. Shows only where to look and a question. No pattern name, no complexity, no cleaner approach, no score, no interview line (Q5) |
| S7 | Reviews list | v2.1 | 4 Review card (below) | Empty · List · Delete confirm |
| S8 | Monthly limit | v2.1 | 5 Monthly limit | Under the limit (shows remaining) · Limit reached on the site button, in the popup, and as a note on the Reviews page |

### Diagnosis rules shown in the prototype (sample only)

- Strength: solved is at least 60% of the catalog for the topic.
- Steady: everything in between.
- Gap: solved is below 35% of the catalog. The date is not used.
- Stale note: when a date is known and is more than 30 days old, the date cell adds "Not practiced for a while". It is a note, not a status (Q4).
- Not enough data (date): no accepted problem in the last 20 and nothing tracked by the extension. The topic still shows its solved count, which comes from the profile.
- The real thresholds belong to #323 and the v2.0 spec. These numbers only make the prototype look real.

### Design notes for implementation

- Use token utilities and the primitives in `components/ui/`. The prototype mirrors token names. The prototype's token values are copied from `packages/shared/theme/tokens.css` (2026-12-07). Code still uses token utilities only, never colours copied from the prototype.
- Status is text plus a shape. Colour is never the only signal. Strength uses `success`, Gap uses `warning` (status use only, as the design system says). "Not enough data" is a dashed outline, no colour.
- Score is shown as "4 of 5" text with a decorative bar.
- AI strings are rendered as text nodes. The prototype includes a sample paragraph with an HTML tag in it, to show it printed as text.
- The review opens in a new tab with a stable URL, so it can be reopened from the Reviews list.

## (d) Open questions for the product owner

Existing open points that this design touches are marked with their discovery number.

| # | Question | Recommendation |
|---|---|---|
| Q1 | **Sidebar order and names.** Is Dashboard, Diagnosis, Reviews, Settings right? Should "Diagnosis" be called "Study plan" or "Skills"? | Keep "Diagnosis": it is the word used in D9. |
| Q2 | **Landing page after sign-in.** Dashboard (as today) or Diagnosis? | Dashboard. It is the daily answer. Diagnosis is weekly. |
| Q3 | **Honest "not enough data".** Is it acceptable that many topics have no date on day one? The alternative is to show the oldest known date or hide the column. | Accept. Both alternatives would show a wrong date. |
| Q4 | **Does the date change a topic's status?** The prototype sets Strength, Steady and Gap from the solved share only. A known date older than 30 days adds a "Not practiced for a while" note. With no date, nothing is said about staleness. | Share only for the status. Date as a note. |
| Q5 | **What may hint mode show (D14)?** The prototype shows only "where to look" and one question. It shows no pattern name, no complexity, no cleaner approach, no score and no interview line. Naming the pattern can give away the solution. Is this the right limit? | Yes. Show nothing that names the technique or the fix. |
| Q6 | **Where does a hint-mode review end?** Next step says "submit again, then ask for a full review". Does the full review count as a second review against the 10? | Yes, each stored review counts (O2). |
| Q7 | **Limit date.** The prototype shows "Jan 1, 2027" for a calendar month in UTC, in the viewer's time zone (O1). Confirm. | Calendar month, UTC. |
| Q8 | **Next step from Diagnosis.** Should a gap link to a list of problems for that topic (from the catalog)? It helps the "Decide" phase but is more work and more catalog terms (O11). | Not in v2.0. Revisit after real use. |
| Q9 | **Setting for AI review (O4).** Should review have its own on/off switch in Settings? The prototype has none yet. | Yes, add a card in v2.1. Not drawn here. |
| Q10 | **Consent (O7).** The prototype has no consent step before the first AI use. Where does it go? | A one-time notice on first use of each AI feature. Needs a screen in the v2.0 and v2.1 specs. |
| Q11 | **Remaining count.** Show "7 of 10 reviews left" next to the button? It adds clarity but makes the limit more visible. | Show it. It prevents surprise. |
| Q12 | **Marketing voice.** The voice page forbids "coach" and "AI-powered". Do v2 posts and the landing page keep that rule? | Product-owner decision. Not part of this issue. |
| O6 | **Import refresh (discovery O6, undecided).** The prototype has an "Import again" button, which assumes a manual refresh. A periodic refresh is also possible. S1 and the v2.0 spec decide. | Decide from the S1 limits. The button is a placeholder. |
| O10 | **Weekly paragraph timing (discovery O10, undecided).** The prototype does not say when the summary is written. A fixed weekday, or the first view after 7 days, are both open. | The tech lead recommends the first view after 7 days (no scheduler). Not decided. |
