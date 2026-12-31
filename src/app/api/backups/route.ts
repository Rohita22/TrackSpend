import { createBackup, listBackups } from "@/db/backup";
import { route } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(() => listBackups());

export const POST = route(() => createBackup("manual"));
