import { getDb } from "@/db";
import { idParam, query, route, type Params } from "@/server/http";
import { pastQuery } from "@/server/schemas";
import { pastCount } from "@/server/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req, ctx: Params) => pastCount(getDb(), await idParam(ctx), pastQuery.parse(query(req))));
