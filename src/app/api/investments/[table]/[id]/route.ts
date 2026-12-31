import { getDb } from "@/db";
import { body, idParam, route } from "@/server/http";
import { tableParam, type TableRowParams } from "@/server/investmentRoutes";
import { editInvestment, removeInvestment } from "@/server/investments";
import { investmentEdit } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = route(async (req, ctx: TableRowParams) => {
  const table = await tableParam(ctx);
  const id = await idParam(ctx, "id");
  const patch = await body(req, investmentEdit(table));
  return editInvestment(getDb(), table, id, patch);
});

export const DELETE = route(async (_req, ctx: TableRowParams) => {
  const table = await tableParam(ctx);
  removeInvestment(getDb(), table, await idParam(ctx, "id"));
  return { ok: true };
});
