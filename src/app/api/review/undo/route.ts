import { getDb } from "@/db";
import { query, route } from "@/server/http";
import { undoReview } from "@/server/review";
import { reviewQuery } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route((req) => undoReview(getDb(), reviewQuery.parse(query(req)).importId));
