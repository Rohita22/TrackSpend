import { getDb } from "@/db";
import { createCategory, listCategories } from "@/db/repo/categories";
import { body, route } from "@/server/http";
import { categoryNew } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(() => listCategories(getDb()));

export const POST = route(async (req) => {
  const input = await body(req, categoryNew);
  return createCategory(getDb(), input);
});
