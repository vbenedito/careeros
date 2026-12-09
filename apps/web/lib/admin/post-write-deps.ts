/**
 * RDS-52, RDS-54: the real dependencies of the two write routes. Kept apart from
 * `post-write.ts` so its tests inject fakes without Supabase or Next.js.
 */
import "server-only";
import { revalidateTag } from "next/cache";
import { opsPostsWriteToken, siteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { isAdmin } from "./guard";
import type { WriteDeps } from "./post-write";
import { loadPosts } from "./posts";

/** The cached PR reads of the Posts tab (record-prs.ts), dropped after a write. */
const PR_TAGS = ["record-prs", "record-pr-files", "record-pr-status", "record-pr-comments"];

export function writeDeps(): WriteDeps {
  return {
    isAdmin: async () => isAdmin(await createClient()),
    token: opsPostsWriteToken,
    siteOrigin: siteUrl,
    fetcher: fetch,
    now: () => new Date(),
    mainPosts: async () => {
      const posts = await loadPosts();
      return posts.status === "ok" ? posts.posts : null;
    },
    // biome allows warn and error only; the JSON line carries its own `level` (info or warn).
    log: (line) => console.warn(line),
    revalidate: () => {
      for (const tag of PR_TAGS) revalidateTag(tag, { expire: 0 });
    },
  };
}
