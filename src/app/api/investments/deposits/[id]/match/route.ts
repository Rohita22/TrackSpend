import { getDb } from "@/db";
import { body, idParam, route, type Params } from "@/server/http";
import { matchByHand } from "@/server/investments";
import { depositMatch } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const { txId } = await body(req, depositMatch);
  return matchByHand(getDb(), id, txId);
});
