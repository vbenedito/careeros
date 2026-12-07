# Spike 0005 — Can the server read a public LeetCode profile?

Issue #316 (S1) · Spec [v2 discovery](../../../specs/v2/00-discovery.md) (D6–D9, O5, O6, O11) · Date: 2026-12-07 · Result: **counts and the last 20 accepted problems are readable without login, from a home IP; the full solved list is not public; cloud-IP behaviour is untested; the terms of use forbid scraping (risk: high) — product owner decides**

## Question

D7 says: the user enters a public LeetCode username and the server imports the solved problems by topic and difficulty. Can the server do this without the user signing in? What are the limits, the risks and the best refresh model?

## Method

- Script: [`spikes/leetcode-profile/`](../../../spikes/leetcode-profile/) (Node 18+, no dependencies, no cookies). It sends anonymous `POST` requests to `https://leetcode.com/graphql/`.
- The product owner ran it on his Mac (Brazil, residential IP) on 2026-12-07 at 11:08:49Z with Node v26.8.2, using his own public username.
- The sandbox of this session cannot reach leetcode.com. So the desk research below (terms, Cloudflare, blocking) was done on the web, not by calls.
- **Not tested:** any call from Vercel or another cloud IP.

## (a) What data is available per username

All calls were anonymous GraphQL calls to one endpoint. HTTP 200 each time.

| Data | GraphQL field | Result | Time |
|---|---|---|---|
| Profile | `matchedUser` | 200 | 346 ms |
| Solved by difficulty | `submitStatsGlobal.acSubmissionNum` | 200. All 56, Easy 40, Medium 16, Hard 0 | 236 ms |
| Solved by topic | `tagProblemCounts` (advanced, intermediate, fundamental) | 200. 15 topics (array 37, string 16, sorting 12, ...) | 235 ms |
| Languages | `languageProblemCount` | 200. 1 language | n/a |
| Recent accepted | `recentAcSubmissionList`, limit 100 | 200. **Only 20 items returned** | 800 ms |

**The full list of solved problems is NOT public.** What we can read is:

- counts per difficulty,
- counts per topic,
- the last 20 accepted submissions (title, slug, time).

We asked for 100 recent items and got 20, so the public cap appears to be 20. We did not find a public call that lists all solved problems. We only tried the five calls above, so we cannot prove none exists. Listing solved problems by status in the question list likely needs a login (untested).

What this means:

- **D7.** "Imports the solved problems by topic and difficulty" must be read as "imports **counts** by topic and difficulty". It cannot import a problem list.
- **Topic counts overlap.** A problem has several tags, so one problem is counted in each of its topics (array 37 + string 16 + sorting 12 is already more than 56 solved). Do not add topic counts together.
- **D9.** Strengths and gaps per topic can start from these counts. "Days since each pattern was practiced" cannot come from the import, except for the last 20 problems (their timestamps and slugs, joined to the catalog). The real history starts when the user tracks with CareerOS.
- **D8 and PRB-19.** We cannot know which NeetCode 150 problems the user already solved on LeetCode, or avoid counting a problem twice across sites. Only the last 20 can be matched by slug.
- **Progress over time.** Two snapshots of the counts give the change per topic. This is the best way to turn counts into a trend.
- **O5 (ownership).** The data is the same for anyone who types the username, so it is not verified. This matches the recommendation: accept it, and delete the imported data when the username is removed or changed.

## (b) Limits, blocking and failure modes

**Measured (home IP, 2026-12-07):**

- 30 sequential calls, 300 ms apart: 30 x HTTP 200, average 262 ms.
- 10 parallel calls: 10 x HTTP 200, average 616 ms.
- Headers: only Cloudflare ones (`cf-cache-status: DYNAMIC`, `cf-ray` ending in `-GRU`, `server: cloudflare`). No rate-limit or retry headers. So we do not know the limit; we only know that about 45 calls over a few minutes pass.

**Vercel and cloud IPs: untested.** The desk research gives no LeetCode-specific answer. What it shows:

- Cloudflare blocks of server clients are common. LeetCode clients have reported a Cloudflare block page and a 403 on the login call ([vscode-leetcode issue 927](https://www.github.com/LeetCode-OpenSource/vscode-leetcode/issues/927); a later comment says LeetCode support fixed it on their side; other commenters traced the block to HTTP/2 and the client's headers, so this is weak evidence about cloud IPs).
- Other sites block cloud networks. On one public API, a user got 403 from two AWS regions but not from us-east-1; the maintainer said AWS and GCP networks were blocked, with no regional exceptions, because the cloud traffic was mostly duplicate downloads ([Materials Project, AWS block](https://matsci.org/t/api-materialsproject-org-blocks-some-ip-ranges-of-aws/49221)).
- Advice in a Cloudflare community thread for blocked API calls: ask the site owner to allow the IP, change the User-Agent, or use a headless browser ([Cloudflare community](https://community.cloudflare.com/t/cloudflare-blocking-api-requests/732282/6)). We do not recommend the last two: they work around a block, which is against the terms (see c).
- A browser call from a web page fails on CORS ([Obsidian forum](https://forum.obsidian.md/t/need-help-automating-my-leetcode-notes-using-leetcodes-graphql-endpoint/85863)). So the call must be made from a server (or the extension), not from the dashboard page.

**Failure modes to design for:**

| Failure | Sign | Handling |
|---|---|---|
| Blocked or rate limited | HTTP 403 or 429, or a non-JSON Cloudflare page | Stop at once. No retry loop. Show "could not read the profile now, try later" |
| Unknown or private user | `matchedUser` is `null` | Say "profile not found or not public" |
| GraphQL schema change | `errors` in a 200 response, missing fields | Validate the response with a schema; fail closed; log status only |
| Timeout | No answer in a few seconds | Short timeout; same message as blocked |

**Safe fallback.** The product must work without the import. If the import fails, diagnosis uses the data tracked from now on (as for NeetCode). A second fallback to test later: the user's own browser makes the call through the extension (his IP, not ours). That would need an extension change and possibly a new permission, which conflicts with D11. It is an open question for the product owner, not a recommendation.

**Before relying on it, test once from a Vercel function** (a throwaway route, status codes only) and record the result here.

## (c) Terms-of-use risk (for the product owner)

I read [LeetCode's Terms of Service](https://leetcode.com/terms) on 2026-12-07 through a page-summary tool, not a full copy, so the product owner should read the section himself ("Use of Services", restrictions).

- The restrictions ban "crawling", "scraping" or "spidering" any part of the service. They also ban reverse engineering, and processes that run while the user is logged out or that put undue load on the service.
- The terms do not mention an API or robots.txt by name. We could not read robots.txt (the fetch was blocked in this session).
- The GraphQL endpoint is the one LeetCode's own site uses. It is not a documented public API, so it can change or close without notice.

**Rating: HIGH.**

- The ban on scraping is plain, and a server reading profiles without login is what it describes.
- A company product that does this at scale carries more risk than one person's script.
- The data is public and the volume would be small (one user-triggered import), which lowers the chance of action. It does not remove the breach of the terms.
- Possible results: IP block (breaks the feature), a cease-and-desist letter, or a ban of the project's contact. The cost to the core product is low if the fallback in (b) is built.

**Options for the product owner:**

1. Accept the risk with strict limits: import only when the user asks, one user at a time, a cooldown, a clear User-Agent, stop on any 403 or 429. Store counts only.
2. Ask LeetCode for written permission first. Slow, may be refused.
3. Do not call LeetCode from the server. Use only tracked data, or a user-side import. Safest; D7 changes.

## (d) Catalog data (D8, O11)

**LeetCode question data.** The public question list worked anonymously: `questionList` returned `total` 4137 and 100 items per call. Fields per question: `questionFrontendId`, `title`, `titleSlug`, `difficulty`, `isPaidOnly`, `topicTags` (for example `two-sum`, Easy, tags `array` and `hash-table`). So topics and difficulty per problem are available with no AI.

- Full catalog: about 42 calls of 100. Do it once, slowly, from a developer machine or a manual workflow, never on the user's request path.
- The terms in (c) apply to this too. Rating for the catalog alone: **medium to high**, because it is a bulk read. Questions are LeetCode's content ("Our Content" in the terms).
- Keep the stored fields minimal: frontend id, slug, difficulty, topic slugs, paid flag. **Do not store problem statements.** Link to the problem page by slug.
- Refresh: rarely (for example monthly or when a slug is missing), by the same manual script. A missing slug in a user's data is shown as "not in catalog yet".

**NeetCode 150/250.** NeetCode publishes the lists on its site. Copies exist on LeetCode's own discussion board ([list with links to LeetCode problems](https://leetcode.com/discuss/post/5808617/heres-the-list-of-neetcodes-top-150-ques-rydm/); the fetched text names no author and no license) and in many third-party GitHub repositories (for example [this one](https://github.com/yelnar/neetcode)). I could not read NeetCode's own terms: the fetch was blocked in this session. So **the terms and license of the NeetCode list are unverified.** A list of problem slugs grouped by name is mostly facts, but we should not copy NeetCode's text, videos or solutions. Suggested step: the product owner reads NeetCode's terms and, if unclear, writes to NeetCode to ask.

## (e) Recommendation for import refresh (O6)

**One import when the username is saved, plus a manual "refresh" button with a cooldown (for example once per 24 hours per user). No periodic background refresh in v2.0.**

Reasons:

- The profile data is only counts. A snapshot is enough for diagnosis, and a manual refresh before the weekly paragraph is enough.
- No scheduler is needed, which matches D9 and O10 (first view after 7 days).
- Fewer calls means less terms risk, less chance of a cloud-IP block and less load.
- Keep every snapshot (date plus counts). Differences between snapshots give progress per topic.
- Cache the result and never call LeetCode while rendering a page.
- Global safeguards: a kill switch to turn the import off, a per-user cooldown, a small global concurrency limit, stop on 403 or 429.

## (f) Next steps and open questions

1. **Product owner:** decide the terms risk (option 1, 2 or 3 in c). This blocks the v2.0 import design.
2. **Test from Vercel** (status codes only). If it is blocked, decide: extension-side import (conflicts with D11), or no server import.
3. **Product owner:** read NeetCode's terms for the 150/250 list (O11); ask permission if unclear.
4. **Amend D7 wording** in the v2.0 spec: "counts by topic and difficulty, and the last 20 accepted", not "solved problems".
5. **Decide the PRB-19 link** (catalog slug to LeetCode problem) knowing that only the last 20 problems can be matched per user.
6. Check whether any other anonymous call gives a longer solved list. We tried five calls only.
7. Check LeetCode's `robots.txt` and, if the product owner wants, ask LeetCode about an official data path.

## Sources

- Measurements: the numbers come from the product owner's pasted summary of 2026-12-07 (summary block of the script; the full JSON stayed on his computer and is not committed).
- [LeetCode Terms of Service](https://leetcode.com/terms)
- [vscode-leetcode issue 927 (Cloudflare block, 403)](https://www.github.com/LeetCode-OpenSource/vscode-leetcode/issues/927)
- [Materials Project: AWS ranges blocked](https://matsci.org/t/api-materialsproject-org-blocks-some-ip-ranges-of-aws/49221)
- [Cloudflare community: blocked API requests](https://community.cloudflare.com/t/cloudflare-blocking-api-requests/732282/6)
- [Obsidian forum: CORS on the GraphQL endpoint](https://forum.obsidian.md/t/need-help-automating-my-leetcode-notes-using-leetcodes-graphql-endpoint/85863)
- [NeetCode 150 list on LeetCode discuss](https://leetcode.com/discuss/post/5808617/heres-the-list-of-neetcodes-top-150-ques-rydm/)
