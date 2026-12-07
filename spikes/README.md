# Spikes

Time-boxed experiments that answer a technical question before we build on it. Each spike has a written result in `docs/history/spikes/` and is not part of the product or of CI.

| Spike | Question | Result |
|---|---|---|
| [`auth-handoff/`](auth-handoff/) | Can the dashboard give the extension its own Supabase session? (#10, ADR-0003) | Yes — [report](../docs/history/spikes/0003-auth-handoff.md) |
| [`leetcode-profile/`](leetcode-profile/) | Can the server read a public LeetCode profile without login? (#316, S1) | Counts and last 20 only; cloud IPs untested; terms risk high — [report](../docs/history/spikes/0005-leetcode-profile.md) |
| [`submission-result/`](submission-result/) | How does the submission result appear on LeetCode and NeetCode, and how can the code be read? (#317, S2) | Status and counts readable on both sites; LeetCode code needs a page-world script; NeetCode code not yet proven; both return failed test data (privacy risk); stability not measured — [report](../docs/history/spikes/0006-submission-result.md) |
