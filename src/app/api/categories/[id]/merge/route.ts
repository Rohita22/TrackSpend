import { getDb } from "@/db";
import { mergeCategory } from "@/db/repo/categories";
import { body, idParam, route, type Params } from "@/server/http";
import { mergeInto } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const { intoId } = await body(req, mergeInto);
  return mergeCategory(getDb(), id, intoId);
});
