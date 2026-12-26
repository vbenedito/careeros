import "server-only";
import type { LeetCodeProfileReply, LeetCodeRecentReply } from "@careeros/shared";

/** The part of `problem_catalog` (DATA-19) an import needs. */
export interface CatalogRow {
  slug: string;
  topic_slugs: string[];
}

/**
 * DGN-10: what an import stores, from the two replies and the catalog rows of the recent slugs.
 * Counts and dates only: no slug of a problem leaves this function.
 */
export function importCounts(
  profile: LeetCodeProfileReply,
  recent: LeetCodeRecentReply,
  catalog: CatalogRow[],
) {
  const { submitStatsGlobal, tagProblemCounts } = profile.data.matchedUser;
  const count = (difficulty: string) =>
    submitStatsGlobal.acSubmissionNum.find((e) => e.difficulty === difficulty)?.count ?? 0;

  const topicsOf = new Map(catalog.map((row) => [row.slug, row.topic_slugs]));
  const latest = new Map<string, number>();
  for (const { titleSlug, timestamp } of recent.data.recentAcSubmissionList) {
    for (const topic of topicsOf.get(titleSlug) ?? []) {
      latest.set(topic, Math.max(latest.get(topic) ?? 0, Number(timestamp)));
    }
  }

  // Topic counts are never added together: a tag listed twice keeps the larger count.
  const solved = new Map<string, number>();
  const { advanced, intermediate, fundamental } = tagProblemCounts;
  for (const { tagSlug, problemsSolved } of [...advanced, ...intermediate, ...fundamental]) {
    solved.set(tagSlug, Math.max(solved.get(tagSlug) ?? 0, problemsSolved));
  }

  return {
    easy: count("Easy"),
    medium: count("Medium"),
    hard: count("Hard"),
    all: count("All"),
    topics: [...solved].map(([topic, value]) => {
      const seconds = latest.get(topic);
      return {
        topic_slug: topic,
        solved: value,
        last_accepted_at: seconds === undefined ? null : new Date(seconds * 1000).toISOString(),
      };
    }),
  };
}
