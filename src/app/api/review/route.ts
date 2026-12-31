import { getDb } from "@/db";
import { query, route } from "@/server/http";
import { reviewQueue } from "@/server/review";
import { reviewQuery } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route((req) => reviewQueue(getDb(), reviewQuery.parse(query(req)).importId));
