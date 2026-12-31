import { getDb } from "@/db";
import { route } from "@/server/http";
import { suggestions } from "@/server/transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(() => suggestions(getDb()));
