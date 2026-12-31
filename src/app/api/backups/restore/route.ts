import { restore } from "@/server/backups";
import { route } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(restore);
