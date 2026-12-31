import { getDb } from "@/db";
import { body, idParam, route, type Params } from "@/server/http";
import { impact, undo } from "@/server/imports";
import { confirmUndo } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (_req, ctx: Params) => impact(getDb(), await idParam(ctx)));

export const POST = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  await body(req, confirmUndo);
  return undo(getDb(), id);
});
