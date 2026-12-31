import { exportDatabase } from "@/db/backup";
import { today } from "@/server/dates";
import { route } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(() =>
  new Response(new Uint8Array(exportDatabase()), {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Disposition": `attachment; filename="trackspend-${today()}.db"`,
    },
  }));
