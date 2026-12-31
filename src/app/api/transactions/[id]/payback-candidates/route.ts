import { getDb } from "@/db";
import { idParam, query, route, type Params } from "@/server/http";
import { candidates } from "@/server/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req, ctx: Params) => candidates(getDb(), await idParam(ctx), query(req).q));
