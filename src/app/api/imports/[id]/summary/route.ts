import { getDb } from "@/db";
import { idParam, route, type Params } from "@/server/http";
import { summary } from "@/server/imports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (_req, ctx: Params) => summary(getDb(), await idParam(ctx)));
