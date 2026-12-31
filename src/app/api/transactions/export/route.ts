import { getDb } from "@/db";
import { today } from "@/server/dates";
import { query, route } from "@/server/http";
import { txFilter } from "@/server/schemas";
import { exportCsv } from "@/server/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route((req) =>
  new Response(exportCsv(getDb(), txFilter.parse(query(req))), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="transactions-${today()}.csv"`,
    },
  }));
