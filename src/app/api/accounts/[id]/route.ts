import { getDb } from "@/db";
import { renameAccount } from "@/db/repo/accounts";
import { body, idParam, route, type Params } from "@/server/http";
import { accountEdit } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = route(async (req, ctx: Params) => {
  const id = await idParam(ctx);
  const { name } = await body(req, accountEdit);
  return renameAccount(getDb(), id, name);
});
