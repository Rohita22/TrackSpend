import { getDb } from "@/db";
import { body, idParam, route, type Params } from "@/server/http";
import { putRule, removeRule } from "@/server/merchants";
import { direction, ruleInput } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = Params<"id" | "direction">;

export const PUT = route(async (req, ctx: Ctx) => {
  const id = await idParam(ctx, "id");
  const way = direction.parse((await ctx.params).direction);
  const input = await body(req, ruleInput);
  return putRule(getDb(), id, way, input);
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const id = await idParam(ctx, "id");
  return removeRule(getDb(), id, direction.parse((await ctx.params).direction));
});
