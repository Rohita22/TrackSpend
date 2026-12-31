import { getDb } from "@/db";
import { deleteDraft } from "@/db/repo/imports";
import { idParam, route, type Params } from "@/server/http";
import { preview } from "@/server/imports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (_req, ctx: Params) => preview(getDb(), await idParam(ctx)));

export const DELETE = route(async (_req, ctx: Params) => {
  deleteDraft(getDb(), await idParam(ctx));
  return { ok: true };
});
