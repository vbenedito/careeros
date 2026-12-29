# ADR-0016 — Server-side LLM calls behind a thin provider interface, with a fixed prompt-injection boundary

Status: **Accepted** (2026-12-07, #318; effective when the DGN spec passes gate 5) · Date: 2026-12-07 · PR: #313 · Source: [v2 discovery](../../specs/v2/00-discovery.md) D9, D10, D12–D15, D18–D23

## Context
- v2 adds two AI features: a short weekly paragraph in the diagnosis (v2.0, D9) and a code review of the user's submission (v2.1, D12–D15). There is no LLM infrastructure today: no provider SDK, no AI route, no AI secret.
- The product owner decided (2026-12-07): LLM calls **only on the server**, in Next.js route handlers on Vercel; the API key is **never in the extension** (D21). A thin provider interface; Anthropic first, a mid-size model for reviews and a small model for the weekly paragraph (D22). Code and problem text are data, never instructions; the model has no tools; the output is schema-validated JSON; the dashboard never renders model output as HTML (D23).
- Limits come from the entitlements foundation ([ADR-0012](0012-entitlements.md), ENT): reviews per month, code size, one review per 10 s per account (D20).
- Existing rules that apply: validate external input with schemas from `packages/shared` (AGENTS.md §3); never log tokens, emails, URLs or non-tracked hosts; secrets are server-only env vars (ENV); the privacy page lists every processor and international transfer (SEC-13).
- The input to a review is **untrusted**: the user's code and anything read from a third-party page can contain text written to steer the model ("ignore previous instructions…").

## Options
1. **Route handlers in `apps/web` behind a thin provider interface** (one interface, one Anthropic adapter, the provider's official SDK or plain `fetch`). Same deployment, same session auth and same Supabase access as the other routes. One place for limits, logging rules and the key.
2. **Calls from the extension** (our key or a user's own key). Rejected by D21: the key would ship to every browser, and limits could not be enforced.
3. **Supabase Edge Functions.** A second runtime and deployment, secrets in two places, and session checks written again. No gain over option 1 for two calls.
4. **A multi-provider framework** (an AI SDK or an agent framework). Brings streaming, tools and agent loops we do not want (no tools is a rule, D23), and a larger dependency. Two calls with JSON output do not need it.

## Decision
Option 1.

**Where it runs**
- Route handlers in `apps/web` (Node runtime), behind the user's Supabase session, like the other dashboard API routes. The extension never calls the provider; in v2.1 it calls our route with the user's session.
- The API key is a server-only env var (for example `ANTHROPIC_API_KEY`). It is never in the extension, never in a client bundle (a test checks that no client code reads it), never logged, never echoed in an error.

**Provider interface**
- One module (for example `apps/web/lib/llm/`): `generate(task, input) → { output, usage }`. A **task** is a fixed name (`weekly_summary`, `code_review`) with its own system prompt (a file in the repo), model, output schema, max output tokens and timeout. Callers name the task; they never pass a model, a system prompt or free-form instructions.
- The model per task is configuration (D22: small for `weekly_summary`, mid-size for `code_review`); exact model IDs are set at implementation. Changing provider means a second adapter behind the same interface.
- Tests use a fake provider; CI never calls the real one.

**Prompt-injection boundary (D23)**
1. **Data, never instructions.** The system prompt is fixed in the repo and never contains user or page text. User code, problem text, usernames and anything read from a page go only into the user message, inside clearly marked data blocks, after a line that says the block is data to analyse and may contain instructions that must be ignored.
2. **No tools.** No tool definitions, no web access, no second call driven by model output. The model can only return text.
3. **Schema-validated JSON.** The output is parsed and validated with a Zod schema in `packages/shared` (for the review: pattern, time complexity, space complexity, cleaner approach, what to say in the interview, score as an integer 1–5; each text field has a length limit). Invalid output is not stored and not shown; the call counts as failed.
4. **Never rendered as HTML.** The dashboard shows every field as plain text (React text nodes; no `dangerouslySetInnerHTML`, no Markdown-to-HTML, no links made from model text). Code in the output is shown in a `<pre>` as text.
5. **Output has no effects.** Model output is never used as a URL, a query, a command or a database key; it is only stored as the validated card and shown.
6. **Hint mode** (D14) is a separate prompt and a separate schema with no field for solution code. The residual risk that a hint still reveals too much is accepted: it is the user's own problem and code.

**Limits and cost**
- Before a call, the route checks the entitlements of the caller's plan (ENT pattern, server-owned): code size, the per-account interval and the monthly count. The count is kept in the database and changed under the per-user lock, so two parallel requests cannot pass the limit.
- Each task has max output tokens and a timeout. A server-side kill switch turns all AI calls off; a monthly spend cap is set by the product owner (open point O8).
- For each call, the server stores only metadata (task, model, input and output tokens, latency, status) for `/admin` cost tracking. Never the prompt, the code or the output in logs.

**What is sent to the provider**
- `weekly_summary`: the diagnosis numbers (topics, counts, days since practice). No email, no user id, no username.
- `code_review`: the code, language, result status and runtime, the problem slug and title, catalog topics and difficulty. No email, no user id.
- The provider is named on the privacy page as a processor, with the international transfer (SEC-13). Its data-retention and training terms are checked and recorded in an update to this ADR before acceptance (open point O7).

**Failure**
- Provider error, timeout or invalid output: the diagnosis shows the numbers without the paragraph; the review shows an error and does not count against the monthly limit (open point O2).

## Consequences
+ One place holds the key, the limits, the prompts and the logging rules; a new AI task is a new task entry, not new plumbing.
+ The injection boundary is structural (no tools, fixed prompts, schema, text-only rendering), not only a prompt instruction.
+ Provider can change behind the interface.
− Every AI request costs a server round trip and money; abuse must be stopped by the limits and the kill switch.
− A new processor and an international transfer to disclose (SEC-13), and possibly an opt-in (O7).
− One new dependency (the provider SDK) or a small hand-written client; to be justified in the implementing PR.
− Model output quality cannot be fully tested in CI; the schema and the fake provider test the plumbing only.

## Update 2026-12-07 (#318): accepted with the v2.0 spec

Accepted with [DGN](../../specs/v2/01-diagnosis.md) (proposed until v2.0 gate 5). The decision above is unchanged. What the v2.0 spec fixes:

- **Tasks.** v2.0 has one task, `weekly_summary` (DGN-38). `code_review` comes with the v2.1 spec.
- **Consent (O7).** A one-time notice on first use of each AI feature (product owner, Q10, 2026-12-07). Nothing is sent before the user accepts it; the acceptance is stored per feature (DGN-31, DATA-23).
- **Cost controls (O8).** A kill switch (`AI_ENABLED`, missing = off) and a monthly spend cap per calendar month in UTC (`AI_MONTHLY_SPEND_CAP_USD`), checked before each call from the call metadata (DGN-40..42). The cap value is the product owner's: USD 5 (P2, 2026-12-07); if it is missing in an environment, AI calls stay off. Max output tokens and timeout per task are constants of the spec.
- **Exact models (O12).** Still set at implementation, in config.

**Provider data terms (O7).** The repository does not record Anthropic's current API terms, and this update does not assume them. The tech lead checks them from Anthropic's own published terms and records the answers here before the step named (DGN section 8):

1. **V1** How long API inputs and outputs are kept; whether zero data retention is available for this account. Before #321 is merged.
2. **V2** Whether API inputs or outputs are used to train models under the commercial terms. If yes: stop and ask the product owner. Before #321 is merged.
3. **V3** Where data is processed, and the transfer mechanism for LGPD (data processing addendum, contract clauses). Before #326.
4. **V4** The sub-processor list and where it is published. Before #326.

Answers:

- **V1 (2026-12-26): kept up to 30 days; zero retention is not enabled and is only given on request.** Anthropic deletes API inputs and outputs automatically within 30 days ([organization data retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data), page updated 2026-07-01). Exceptions: features where the customer controls retention, such as the Files API (not used here); a zero-data-retention agreement; enforcement of the Usage Policy (flagged content up to 2 years, safety classifier scores up to 7 years); feedback submissions (5 years); legal duties. Zero retention is not self-serve: Anthropic approves it and turns it on per organization ([API and data retention](https://platform.claude.com/docs/en/build-with-claude/api-and-data-retention)), so we do not count on it. The same page lists "Covered Models" that need 30-day retention (Fable, Mythos and Opus 5.6 models); the Haiku model used here is not one of them. With structured outputs the JSON schema is cached for up to 24 hours; ours holds no user data.
- **V2 (2026-12-26): no training on our data, so no stop is needed.** Under the [Commercial Terms](https://www.anthropic.com/legal/commercial-terms) (effective 2025-06-17), section B, Anthropic may not train models on customer content from the services. Two more points from the same terms: section D.3 asks the customer to tell its users that factual statements in outputs should be checked, which the label of DGN-34 ("Written by AI. It can be wrong.") must cover (to confirm in #325 and #326); and the data processing addendum is part of the terms (section C), an input for V3.
- **V3 (2026-12-29): stored in the United States, processed in several regions; no Brazilian contract clauses.** Anthropic stores API data in the US and by default may process it in selected countries in the US, Europe, Asia and Australia; for safety review, support and incidents also where it or its affiliates operate ([server locations](https://privacy.claude.com/en/articles/7996890-where-are-your-servers-located-do-you-host-your-models-on-eu-servers), page dated 2026-06-15). The API has a data residency setting; we do not use it. The [data processing addendum](https://www.anthropic.com/legal/data-processing-addendum) (effective 2025-02-24) is part of the commercial terms. Its transfer clauses are the EU clauses, the UK addendum and the Swiss addendum. It does not name Brazil, the LGPD or the ANPD's standard clauses (Resolution CD/ANPD 19/2024), so LGPD article 33, item II is **not** our basis. The basis the privacy page names is **article 33, item IX**: the transfer is needed for a case of article 7, item V, the service the user asked for (the notice of DGN-31, then **Continue**). The page names the same basis for the username the import sends to LeetCode. **Approved by the product owner with the page text on 2026-12-29 (#326);** it is the tech lead's reading, not legal advice.
- **V4 (2026-12-29): published, 22 companies.** The addendum (Schedule 4) points to [anthropic.com/subprocessors](https://www.anthropic.com/subprocessors), which opens Anthropic's trust center. For all products it lists Google Cloud, Amazon Web Services, Microsoft Azure and Cloudflare (worldwide) and Brave Search (US); the others are for some products only (support, billing, email, abuse checks, web search). Anthropic gives notice before a new one gets access, and a customer has 15 days to object. The privacy page links to the list and does not copy it, because it changes.

What the privacy page must say is in SEC-13 (amended 2026-12-07, #318). No real provider call is made in production before items 1–4 are answered and the privacy page is live (DGN-44).

## Update 2026-12-26 (#321): implementation

- **Client.** A small hand-written client over `fetch` (`apps/web/lib/llm/anthropic.ts`), no SDK and no new dependency: there is one endpoint, with no tools and no streaming.
- **Model (O12).** `weekly_summary` uses `claude-haiku-5-5`, the smallest current Claude model: USD 0.10 per million input tokens and USD 0.50 per million output tokens for prompts up to 100,000 tokens ([pricing](https://platform.claude.com/docs/en/about-claude/pricing), checked 2026-12-26). Its thinking mode is turned off, because thinking tokens count toward the 300-token output limit.
- **Spend cap.** The check uses the calls already recorded, so it is a guard, not a hard limit: parallel calls can pass it together, a call that returns no usage (timeout, network or HTTP error) counts as 0 tokens, and a call whose record fails is missing from the sum. If the month's cost cannot be read, no call is made. **Proposed, needs the product owner's approval:** also set a spend limit in the provider's console before the first real call, as a second guard.

## Update 2026-12-29 (#399): a second provider, chosen by a setting

The product owner asked to use OpenAI now and to change the model later without a code change. The decision (option 1) is unchanged; this uses the "second adapter behind the same interface" it planned for.

- **Setting.** `AI_MODEL` picks one id from a list in the code (DGN-57). It is not free text, because the spend cap needs the model's price and the privacy page must name the company that gets the data. The default stays `claude-haiku-5-5`.
- **Still no framework** (option 4): two small adapters over `fetch`, no new dependency.
- **OpenAI adapter** (`apps/web/lib/llm/openai.ts`): the Responses API, no tools. `store: false`, because by default OpenAI keeps the answer for 30 days to be read again. Reasoning is turned off (`effort: "none"`), because reasoning tokens count toward the 300-token output limit.
- **Model.** `gpt-6-luna`, OpenAI's small current model: USD 0.10 per million input tokens (0.125 when they are written to its cache) and USD 0.50 per million output tokens ([model](https://developers.openai.com/api/docs/models/gpt-6-luna), [pricing](https://developers.openai.com/api/docs/pricing), checked 2026-12-29). The cap counts all input at 0.125, so it is never late.
- **Consent** is per provider (DATA-23): an acceptance that named Anthropic does not allow sending the numbers to OpenAI.
- **Rollback.** A release from before #399 does not know the price of `gpt-6-luna`. After one recorded call of it, that release makes no AI call until the next month in UTC (the cost is unknown, DGN-41). Nothing is sent; only the new summaries stop.
- **Not tested against the real API** in this change: the format comes from OpenAI's documentation, and CI uses fakes. The first real call is the product owner's.

**OpenAI's data terms (V1 to V4, read 2026-12-29 through a page-reading tool):**

- **V1: up to 30 days.** Abuse monitoring logs, which can hold inputs and outputs, are kept for up to 30 days; longer when the law requires it or when it is reasonably needed to protect the services or a third party from harm ([your data](https://developers.openai.com/api/docs/guides/your-data)). With `store: false` the answer is not kept to be read again. One short-lived copy remains possible: prompt caching may keep encrypted data on OpenAI's own machines for up to 24 hours (same page). That is inside the 30 days that the privacy page states. Zero retention needs OpenAI's approval, so we do not count on it.
- **V2: no training by default, so no stop is needed, with one condition.** Since 2023-03-01 API data is not used for training unless the customer opts in (same page). **The OpenAI organization of the key must not share inputs and outputs with OpenAI** (its data controls). OpenAI has offered free daily tokens in exchange for that sharing, so credit that was not bought needs a check. The product owner checks it before the first real call.
- **V3: no fixed place; no Brazilian contract clauses.** A normal project has "Global" data residency, so no country is promised. OpenAI's own companies that serve the API are in the United States, Ireland, the United Kingdom and Japan, and its cloud providers are in those and many other countries ([sub-processor list](https://openai.com/policies/sub-processor-list/), page dated 2026-12-15). The [data processing addendum](https://openai.com/policies/data-processing-addendum/) (effective 2026-01-01) applies by using the services; its transfer clauses are the EU clauses, with a UK addendum. It does not name Brazil or the LGPD. So the basis is the same as for Anthropic: LGPD article 33, item IX.
- **V4: published.** The list above, with a form to be told about new companies. The addendum gives a customer 30 days to object. The privacy page links to the list and does not copy it.

**Needs the product owner before the first real call with OpenAI:** approval of the OpenAI text of the privacy page, and the check of V2.
