import { getDb } from "@/db";
import { body, idParam, route, type Params } from "@/server/http";
import { editStatement } from "@/server/imports";
import { correctedStatement } from "@/server/statementSchema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PUT = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const statement = await body(req, correctedStatement);
  return editStatement(getDb(), id, statement);
});
