import { getDb } from "@/db";
import { body, idParam, query, route, type Params } from "@/server/http";
import { refileCard } from "@/server/review";
import { fileInput, reviewQuery } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req, ctx: Params<"txId">) => {
  const id = await idParam(ctx, "txId");
  const input = await body(req, fileInput);
  return refileCard(getDb(), id, input, reviewQuery.parse(query(req)).importId);
});
