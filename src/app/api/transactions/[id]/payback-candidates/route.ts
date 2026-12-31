import { getDb } from "@/db";
import { idParam, query, route, type Params } from "@/server/http";
import { candidatesQuery } from "@/server/schemas";
import { candidates } from "@/server/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req, ctx: Params) => {
  const { q, ...sides } = candidatesQuery.parse(query(req));
  return candidates(getDb(), await idParam(ctx), q, sides);
});
