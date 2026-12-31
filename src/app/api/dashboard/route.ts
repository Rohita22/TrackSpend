import { getDb } from "@/db";
import { dashboard, defaultMonth } from "@/server/dashboard";
import { monthEnd, monthStart } from "@/server/dates";
import { HttpError, query, route } from "@/server/http";
import { dashboardQuery } from "@/server/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route((req) => {
  const q = dashboardQuery.parse(query(req));
  const db = getDb();
  const month = defaultMonth(db);
  const from = q.from ?? monthStart(month);
  const to = q.to ?? monthEnd(month);
  if (from > to) throw new HttpError(400, "The start date is after the end date.");
  return dashboard(db, q.account, from, to);
});
