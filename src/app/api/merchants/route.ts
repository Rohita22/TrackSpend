import { getDb } from "@/db";
import { query, route } from "@/server/http";
import { merchantRows } from "@/server/merchants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route((req) => merchantRows(getDb(), query(req).q));
