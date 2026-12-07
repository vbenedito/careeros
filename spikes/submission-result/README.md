# Spike S2 — submission result on LeetCode and NeetCode (#317)

A throwaway Chrome extension that records **how the submission result appears** on `leetcode.com/problems/*` and `neetcode.io/problems/*` (DOM and network), whether the **editor code is reachable** (DOM, page-world Monaco, site storage), where a **button could sit**, and whether the **problem text** is on the page. It answers D26 S2, O9 and O13 in [`specs/v2/00-discovery.md`](../../specs/v2/00-discovery.md) and feeds [ADR-0017](../../docs/adr/0017-content-script-host-permissions.md). Phase 1 is this probe; the written result comes after the product owner sends the JSON files.

Agents never handle passwords. You sign in yourself, in your own Chrome.

## Privacy: what the export never contains

- No submitted code, no editor text (only lengths and counts).
- No cookies, auth headers, tokens, request bodies, emails or usernames.
- Network records keep only: host, path (long digit runs replaced by `#`), HTTP method, GraphQL `operationName`, status, content type, the **key names** of the JSON response, and, only for the submit and result-check calls, values of a short allow-list of result fields (status, runtime, memory, language, counts). No ids. Other calls keep key names only; key names are redacted like paths. Query strings are dropped.
- Storage records keep only key names (digits redacted) and value **lengths**.
- DOM records keep only the matched status text (60 chars, emails replaced by `[email]`), never the surrounding container text (only its length). The first run showed that container text can hold your display name and code.

Open the JSON in a text editor before sending it. If you see anything personal, delete it and tell the tech lead.

## What it needs

- Chrome 111 or newer (for `world: "MAIN"` content scripts). Mac is fine.
- Folder: `spikes/submission-result/extension/` (manifest uses the ADR-0017 option 1 set: `alarms`, `idle`, `storage`, `tabs`, four host permissions, content scripts on `/problems/*`).

## Steps: record the result

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, pick `spikes/submission-result/extension/`.
2. Open `https://leetcode.com`, sign in yourself. Open one problem (`/problems/<slug>/`). **Reload the page** after loading the extension.
3. Submit a correct solution and wait for the result. Then change the code to a wrong answer and submit again. (You may also click Run once.)
4. Click the extension icon, then **Export JSON**. A file `s2-leetcode.com-<time>.json` is downloaded.
5. Repeat steps 2–4 on `https://neetcode.io` (one problem, one accepted, one wrong answer). Reload after opening the problem. Export again.
6. Send the two JSON files (and any popup message that looked wrong).

If the popup says "No spike script on this tab", reload the problem page and try again. Do not close the tab between submit and export (records live in the page).

## Steps: read the install permission warning

The spike exports nothing about permissions, so we read Chrome's own text.

1. **Main set.** `chrome://extensions` → **Pack extension** → Extension root directory: `spikes/submission-result/extension/` → **Pack Extension**. Chrome writes `extension.crx` and `extension.pem` next to the folder. Do not commit them.
2. Remove the unpacked extension (to avoid a duplicate), then drag `extension.crx` onto the `chrome://extensions` page. Chrome shows the install dialog. Copy the **exact warning text** (or screenshot it) and paste it in your reply.
3. If Chrome refuses the drag-in ("Package is invalid" or "can only be installed from the Web Store"), use the fallback: load unpacked, click **Details** on the extension, and paste the text under **Permissions** and **Site access**.
4. **Variant (scripting + host permissions only).** Pack `spikes/submission-result/extension-variant-scripting/` the same way and drag it in (or load unpacked and read Details). It has `scripting` plus the same four hosts, no content scripts, and does nothing. Paste the warning text, or write "no warning shown".
5. Delete the `.crx` and `.pem` files when done.

## What a record looks like

- `dom[]`: each node whose text matches a status word (Accepted, Wrong Answer, ...): selector path, `data-*` and `aria-label` attributes, container text length (not the text), extracted status/runtime/memory/language, placement (parent path, sibling tags, size), and milliseconds since the Submit click.
- `net[]`: one entry per JSON/XHR call: path, method, status, response key names, allow-listed values.
- `editor`: Monaco present or not, model count and **length**, other editors in the DOM, localStorage/sessionStorage/IndexedDB key names that match the problem slug.
- `problemText[]`: selector, match count and character count only.
- `submitClicks[]`: label and selector of the Submit/Run buttons.

This is a spike. It is not part of the product or of CI.
