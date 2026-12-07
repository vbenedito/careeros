# ADR-0017 — Content script and host permissions on LeetCode and NeetCode for AI review (amends the ADR-0006 permission policy)

Status: Proposed · Date: 2026-12-07 · PR: #313 · Source: [v2 discovery](../../specs/v2/00-discovery.md) D11–D17 · Amends: [ADR-0006](0006-tabs-permission.md) (permission policy)

## Context
- Since v0 the extension has only `alarms`, `idle`, `storage`, `tabs`; no host permissions, no `scripting`, no content scripts (SEC-01, SEC-03, [ADR-0006](0006-tabs-permission.md); kept for the store by STORE-03). CI enforces it: the manifest test checks the permission set, and STORE-08 fails the build on any `host_permissions`, optional permissions or `content_scripts`. The store description and the landing page say "Never reads page content".
- v2.1 (AI review) needs, on `leetcode.com` and `neetcode.io` only (D12, D13, D17):
  - to read the **submission result** (status, language, runtime) when it appears;
  - to **inject a "Review with AI" button** next to it;
  - to read the **code** only when the user clicks the button (or "Review last submission" in the popup).
- v2.0 needs no new permission (D11).
- Chrome rule: when an extension update adds a **required** permission with a new install warning, Chrome **disables the extension for existing users** until they accept it. **Optional** permissions requested later do not disable it.
- How the result and the code can be read, and how stable that is, is the subject of spike S2 (D26). This ADR fixes the permission model and the boundary; S2 fixes the reading technique.

## Options
1. **Static content script with required host permissions.** `content_scripts` with `matches` for `https://leetcode.com/problems/*`, `https://neetcode.io/problems/*` (and `www.`). Simple and always on. Every user gets the warning "Read and change your data on leetcode.com and neetcode.io", including users who never use AI review, and **every existing install is disabled on update** until the user accepts.
2. **Optional host permissions + content script registered at run time.** `optional_host_permissions` for the two sites; the `scripting` permission to register the content script with `chrome.scripting.registerContentScripts` once the user grants access. The request happens when the user turns on AI review (a user gesture in the popup, or a dashboard button that opens the popup step). Existing installs are not disabled; only users who opt in see the warning. More states (not granted / granted / revoked in Chrome settings), and ADR-0006's old objection (a grant needs a gesture inside the extension) applies, but here it is one opt-in, not one per domain.
3. **Network reading** (`webRequest`, `debugger`). MV3 `webRequest` cannot read response bodies; `debugger` shows a strong warning and a banner on the page. Rejected.
4. **No extension change**: the user pastes the code into the dashboard. Does not meet D13 (button next to the result). Rejected as the main path; it may remain a later fallback.

## Decision
**Recommended: option 1** (static content script, required host permissions). The product owner confirmed (2026-12-07, discovery D28) that he is the only active user, so the main cost of option 1, existing installs disabled on update, does not apply; option 1 is simpler and has fewer states. The final choice is made when this ADR is accepted. Option 2 stays the fallback if the user base grows before v2.1 ships, or if an opt-in per user is wanted for privacy.

**Permissions**
- Option 1: a `content_scripts` entry with `matches` only on the `/problems/*` paths of `https://leetcode.com`, `https://www.leetcode.com`, `https://neetcode.io` and `https://www.neetcode.io`, and the matching host permissions. No `<all_urls>`, no other host, no `scripting`, no `webRequest`, no `debugger`.
- The script does nothing until the account turns AI review on (the setting is read with the tracked-site refresh, like PRB-03, and fails closed like PRB-04). With it off, the script injects no button and reads nothing.
- (Option 2, if chosen instead: `scripting` plus `optional_host_permissions` for the same four origins; the script is registered with `chrome.scripting.registerContentScripts` only after the grant and unregistered when AI review is turned off or the grant is revoked.)

**What the content script may do**
- Read only: the submission status, language and runtime when a result appears; the code only after a **trusted click** (`event.isTrusted`) on our button, or a request from the popup's "Review last submission". It never reads other parts of the page, never reads other tabs, and never runs on other paths or sites.
- Inject one button in a **shadow root**, with fixed text; no page-provided HTML is ever inserted.
- Talk only to the extension's service worker by message. It never calls our API or the provider itself. It holds no session token.
- The page is **untrusted**: it can change its own DOM. The service worker validates every message with schemas from `packages/shared` (status from a fixed list, language from a fixed list, runtime a bounded number, code ≤ 20 KB, D20). A forged result only affects the user's own review and limit (discovery O14).
- Code is not kept in extension storage longer than needed to send it; the last result (without code) may be kept for the popup fallback (discovery O3).

**Which world**
- Default: the isolated world. If S2 shows the code can only be read from the page's own JavaScript (the editor), a minimal script in the page world is allowed only to read the editor text on our click and post it to the isolated script; this choice is recorded in an update to this ADR after S2.

**Specs and checks to amend in the v2.1 spec** (not in this PR)
- SEC-01 (content script exception, what is read, what is never read), SEC-03 and STORE-03 (permission list), STORE-08 (the CI check allows exactly this content script and these hosts, and nothing else), the manifest test, SEC-13 privacy page, the store description and privacy answers, landing FAQ 1, the architecture overview, README and marketing claims, all gated by an `EXTENSION_FEATURES` entry (ENV-05c) for the version that ships this.
- ADR-0006 gets a dated update pointing here once this ADR is accepted.

## Consequences
+ Option 1 is the simplest model: one manifest entry, no grant states. With one active user (D28), the disable-on-update cost is paid once, by the product owner.
+ The reading surface is small and listed: two hosts, one path family, three result fields, code on click.
− The claim "Never reads page content" can no longer be made without a qualifier; store, landing, privacy page and marketing copy change, and the product owner decides the new claim.
− A new Chrome Web Store review; host permissions usually get a slower, deeper review.
− The reading code depends on LeetCode's and NeetCode's page structure and can break without notice; S2 measures how stable it is, and the button must fail quietly (no button) rather than read the wrong thing.
− With option 1, every new install shows the LeetCode and NeetCode warning, even for users who never use AI review; the script stays inert until the setting is on.
− If option 2 is chosen instead: more extension states (not granted, granted, revoked outside the extension).
