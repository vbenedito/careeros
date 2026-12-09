/**
 * RDS-54: POST /admin/posts/<stem>/hold, Stop this post (adds the label `hold` to the record
 * PR). Admins only (404 otherwise); all checks are in `lib/admin/post-write.ts`.
 */
import { handleWrite } from "@/lib/admin/post-write";
import { writeDeps } from "@/lib/admin/post-write-deps";

export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: { params: Promise<{ stem: string }> }) {
  return handleWrite("hold", request, (await ctx.params).stem, writeDeps());
}
