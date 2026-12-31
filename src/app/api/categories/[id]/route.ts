import { getDb } from "@/db";
import { updateCategory } from "@/db/repo/categories";
import { body, idParam, route, type Params } from "@/server/http";
import { categoryEdit } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const patch = await body(req, categoryEdit);
  return updateCategory(getDb(), id, patch);
});
