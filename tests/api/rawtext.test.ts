/** The review card shows the bank description exactly as printed (contract section 6). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ReviewQueue } from "@/shared/types";
import { client } from "../helpers/api";
import { API_ENABLED, startServer, type Server } from "../helpers/server";
import { card, dbsCard, dbsPdf, netsQr, ocbcPdf, payNowPerson, type Row } from "../helpers/statements";

/** The description column: the type line, then each detail line. */
const printed = (row: Row) => [row.type, ...row.details].join("\n");

const ocbcRows: Row[] = [
  card("2025-01-02", "Mixed Case SHOP - EAST S", 500),
  netsQr("2025-01-03", "IBIS COFFEE STALL", 180),
  payNowPerson("2025-01-04", "PERSON PLACEHOLDER", 2000),
];
const dbsRows: Row[] = [
  dbsCard("2025-02-03", "MANATEE MART SG 03FEB", 900),
  {
    date: "2025-02-04", type: "Advice Funds Transfer",
    details: ["FT000000XX00000000", "IB:PERSON PLACEHOLDER", "VALUE DATE : 04/02/2025"], in: 100,
  },
];

describe.skipIf(!API_ENABLED)("bank description", () => {
  let server: Server;
  const api = client(() => server);
  beforeAll(async () => { server = await startServer(); }, 60_000);
  afterAll(async () => server?.stop());

  it.each([
    ["OCBC card, NETS QR and PayNow", () => ocbcPdf({ month: "2025-01", opening: 100_000, rows: ocbcRows }), ocbcRows],
    ["DBS", () => dbsPdf({ month: "2025-02", opening: 100_000, rows: dbsRows }), dbsRows],
  ] as const)("%s: review and transactions keep every printed line", async (_, make, rows) => {
    const summary = await api.importPdf(make());
    const expected = rows.map(printed);
    const { cards } = await api.call<ReviewQueue>("GET", `/api/review?importId=${summary.import.id}`);
    expect([...cards].sort((a, b) => a.tx.date.localeCompare(b.tx.date)).map((c) => c.tx.rawText)).toEqual(expected);
    const listed = (await api.transactions({ importId: summary.import.id, sort: "date", order: "asc" })).rows;
    expect(listed.map((t) => t.rawText)).toEqual(expected);
  });
});
