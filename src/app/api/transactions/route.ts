import { getDb } from "@/db";
import { body, query, route } from "@/server/http";
import { newTransaction, paging, txFilter } from "@/server/schemas";
import { addTransaction, listTransactions } from "@/server/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route((req) => {
  const q = query(req);
  const { limit, offset } = paging.parse(q);
  return listTransactions(getDb(), txFilter.parse(q), limit, offset);
});

export const POST = route(async (req) => {
  const input = await body(req, newTransaction);
  return addTransaction(getDb(), input);
});
