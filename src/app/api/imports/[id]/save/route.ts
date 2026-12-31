import { getDb } from "@/db";
import { body, idParam, route, type Params } from "@/server/http";
import { save } from "@/server/imports";
import { saveImport } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const input = await body(req, saveImport);
  return save(getDb(), id, input);
});
