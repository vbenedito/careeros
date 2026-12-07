# Spike S1 — public LeetCode profile (#316)

A one-off script that checks what a server can read from a **public** LeetCode profile without signing in. The result is in [`docs/history/spikes/0005-leetcode-profile.md`](../../docs/history/spikes/0005-leetcode-profile.md).

## What the script does

- Sends anonymous `POST` requests to `https://leetcode.com/graphql/`. No cookies, no login, no dependencies.
- Reads, for one username: the profile, solved counts by difficulty, solved counts by topic, languages and the recent accepted list.
- Reads the first 100 questions of the public question list (title, slug, difficulty, topic tags) to test the catalog idea.
- Runs a small rate test: 30 sequential calls (300 ms apart), then 10 parallel calls. It stops early on HTTP 429 or 403.
- Makes about 45 requests in total, slowly.

## How to run

You need Node 18 or newer (built-in `fetch`).

```
node leetcode-profile.mjs <username>
```

Use your own public LeetCode username. Run it from your own computer: leetcode.com may block cloud sandboxes.

## Output

- A summary block is printed to the terminal. It has counts and statuses only.
- The full output is written to a JSON file in the **OS temp folder** (`careeros-spike-s1/`). The path is printed at the end.
- That file can contain a username and problem names. It stays local and is **never committed**.

This is a spike. It is not part of the product or of CI.
