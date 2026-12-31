import { getDb } from "@/db";
import { query, route } from "@/server/http";
import { toReviewTogether } from "@/server/imports";
import { toReviewQuery } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route((req) => toReviewTogether(getDb(), toReviewQuery.parse(query(req)).ids));
