import { getDb } from "@/db";
import { body, idParam, route, type Params } from "@/server/http";
import { transactionEdit } from "@/server/schemas";
import { editTransaction, one, removeTransaction } from "@/server/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (_req, ctx: Params) => one(getDb(), await idParam(ctx)));

export const PATCH = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const edit = await body(req, transactionEdit);
  return editTransaction(getDb(), id, edit);
});

export const DELETE = route(async (_req, ctx: Params) => {
  removeTransaction(getDb(), await idParam(ctx));
  return { ok: true };
});
