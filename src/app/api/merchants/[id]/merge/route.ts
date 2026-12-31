import { getDb } from "@/db";
import { mergeMerchants } from "@/db/repo/merchants";
import { body, idParam, route, type Params } from "@/server/http";
import { merchantRow } from "@/server/merchants";
import { mergeInto } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const { intoId } = await body(req, mergeInto);
  const db = getDb();
  mergeMerchants(db, id, intoId);
  return merchantRow(db, intoId);
});
