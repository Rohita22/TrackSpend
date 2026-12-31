import { getDb } from "@/db";
import { route } from "@/server/http";
import { investments } from "@/server/investments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(() => investments(getDb()));
