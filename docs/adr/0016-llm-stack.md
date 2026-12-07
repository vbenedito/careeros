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

Answers: PENDING (tech lead).

What the privacy page must say is in SEC-13 (amended 2026-12-07, #318). No real provider call is made in production before items 1–4 are answered and the privacy page is live (DGN-44).
