import { getDb } from "@/db";
import { suggest } from "@/db/repo/people";
import { query, route } from "@/server/http";
import { suggestQuery } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route((req) => {
  const { type, q } = suggestQuery.parse(query(req));
  return suggest(getDb(), type, q);
});
