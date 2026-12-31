import { getDb } from "@/db";
import { body, route } from "@/server/http";
import { decideTransfer } from "@/server/transfers";
import { transferDecision } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req) => {
  const { outTxId, inTxId, action } = await body(req, transferDecision);
  decideTransfer(getDb(), outTxId, inTxId, action);
  return { ok: true };
});
