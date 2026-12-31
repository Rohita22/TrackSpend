import { getDb } from "@/db";
import { idParam, query, route, type Params } from "@/server/http";
import { skipCard } from "@/server/review";
import { reviewQuery } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req, ctx: Params<"txId">) =>
  skipCard(getDb(), await idParam(ctx, "txId"), reviewQuery.parse(query(req)).importId));
