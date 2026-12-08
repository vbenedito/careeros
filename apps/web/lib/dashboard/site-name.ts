/** Names people know the big study sites by; any other site is shown as its domain (RDS-22, RDS-23). */
const SITE_NAMES: Record<string, string> = {
  "leetcode.com": "LeetCode",
  "neetcode.io": "NeetCode",
  "youtube.com": "YouTube",
};

export function siteName(domain: string): string {
  return SITE_NAMES[domain] ?? domain;
}
