import { getDb } from "@/db";
import { body, route } from "@/server/http";
import { bulk } from "@/server/schemas";
import { bulkEdit } from "@/server/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req) => {
  const edit = await body(req, bulk);
  return bulkEdit(getDb(), edit);
});
