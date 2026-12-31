import { getDb } from "@/db";
import { updateMerchant } from "@/db/repo/merchants";
import { body, idParam, route, type Params } from "@/server/http";
import { merchantRow } from "@/server/merchants";
import { merchantEdit } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const patch = await body(req, merchantEdit);
  const db = getDb();
  updateMerchant(db, id, patch);
  return merchantRow(db, id);
});
