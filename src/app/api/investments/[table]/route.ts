import { getDb } from "@/db";
import { body, route } from "@/server/http";
import { tableParam, type TableParams } from "@/server/investmentRoutes";
import { addInvestment } from "@/server/investments";
import { investmentNew } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req, ctx: TableParams) => {
  const table = await tableParam(ctx);
  const fields = await body(req, investmentNew(table));
  return addInvestment(getDb(), table, fields);
});
