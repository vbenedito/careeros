/**
 * RDS-52: POST /admin/posts/<stem>/save, Save changes (commits the edited record to the open
 * record PR's branch). Admins only (404 otherwise); all checks are in `lib/admin/post-write.ts`.
 */
import { handleWrite } from "@/lib/admin/post-write";
import { writeDeps } from "@/lib/admin/post-write-deps";

export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: { params: Promise<{ stem: string }> }) {
  return handleWrite("save", request, (await ctx.params).stem, writeDeps());
}

/** Any other method gets the same plain 404 as a non-admin POST: nothing tells the route exists. */
const notFound = () => new Response("Not Found", { status: 404 });
export const GET = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
