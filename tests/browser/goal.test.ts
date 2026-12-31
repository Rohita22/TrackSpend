/** The main goal: every month needs fewer cards than the month before. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, soft, openApp, pdf, type App } from "../helpers/browser";
import { tigerEnd, tigerPdf, type TigerSpec } from "../helpers/tiger";
import { atm, card, dbsCard, dbsPdf, interest, ocbcPdf, payNowPerson, toTiger, type Row } from "../helpers/statements";

const day = (month: string, d: number) => `${month}-${String(d).padStart(2, "0")}`;

/** Shops seen so far come back every month, a new one appears in month two, and one person is always paid. */
function monthRows(month: string, index: number): { ocbc: Row[]; dbs: Row[] } {
  const shop = (name: string, d: number) => card(day(month, d), name, 1000 + d + index);
  const shops = ["ZEBRA NOODLES", "QUOKKA BOOKS", "OTTER MART", ...(index > 0 ? ["LEMUR LAUNDRY"] : [])];
  return {
    ocbc: [
      ...shops.map((s, i) => shop(s, i + 2)),
      shop("ZEBRA NOODLES", 12),
      payNowPerson(day(month, 14), "PERSON ONE", 2500),
      atm(day(month, 15), 5000),
      interest(day(month, 20), 111),
      toTiger(day(month, 10), 100_000),
    ],
    dbs: [dbsCard(day(month, 8), "BADGER BAKERY", 640 + index), dbsCard(day(month, 9), "ZEBRA NOODLES", 700 + index)],
  };
}

describe.skipIf(!BROWSER)("fewer cards every month", () => {
  let app: App;
  beforeAll(async () => { app = await openApp(); }, 120_000);
  afterAll(async () => app?.close());

  it("needs 5, then 2, then 1 card over three months of OCBC, DBS and Tiger", async () => {
    await app.goto("/");
    const months = ["2025-01", "2025-02", "2025-03"];
    const measured: { month: string; offered: number; answered: number; filed: string }[] = [];
    let ocbcBalance = 1_000_000;
    let dbsBalance = 500_000;
    let start: TigerSpec["start"];

    for (const [index, month] of months.entries()) {
      const rows = monthRows(month, index);
      const tiger: TigerSpec = {
        month, start,
        deposits: [{ date: day(month, 10), sgd: 100_000 }],
        fx: [{ date: day(month, 11), time: "05:00:00", sgd: 65_000, usd: 50_000 }],
        buys: [{ date: day(month, 12), time: "10:00:00", ticker: "ZZTA", name: "Made Up Alpha", shares: 2, price: 10_000, commission: 99, platform: 100, gst: 18 }],
        rebates: [{ date: day(month, 12), type: "Order Rebate", usd: 600 }],
      };
      await app.upload([
        pdf("one.pdf", ocbcPdf({ month, opening: ocbcBalance, rows: rows.ocbc })),
        pdf("two.pdf", dbsPdf({ month, opening: dbsBalance, rows: rows.dbs })),
        pdf("three.pdf", tigerPdf(tiger)),
      ]);
      const net = (list: Row[]) => list.reduce((a, r) => a + (r.in ?? 0) - (r.out ?? 0), 0);
      ocbcBalance += net(rows.ocbc);
      dbsBalance += net(rows.dbs);
      start = tigerEnd(tiger);

      const offered = await app.toReview();
      await app.save();
      const first = (await app.reviewing().count()) ? (await app.card()).title : "1 of 0";
      expect.soft(Number(first.split(" of ")[1]), `${month}: "1 of N" equals "N cards to review"`).toBe(offered);
      const answered = await app.reviewAll(async (c) => {
        await app.key(c.bank.includes("PERSON ONE") ? "0" : "2", "Enter");
      });
      const text = await app.summary().innerText();
      const filed = /(\d+) of (\d+) transactions filed themselves \(([\d.]+)%\)/.exec(text)?.[0] ?? "";
      measured.push({ month, offered, answered, filed });
      await app.closeDialog();

      if (index === 0) {
        // Contract: the dashboard opens on a tab that has something to show.
        await app.goto(`/?month=${month}`);
        await soft(see(app.page.getByRole("tabpanel"), "first month: the open chart tab is not empty")
          .not.toContainText("One month so far"));
      }
    }

    console.log("Cards per month:", JSON.stringify(measured));
    expect.soft(measured.map((m) => m.answered), "cards answered each month").toEqual([5, 2, 1]);
    expect.soft(measured.map((m) => m.offered), "cards announced on upload").toEqual([5, 2, 1]);
    const percent = measured.map((m) => Number(/\(([\d.]+)%\)/.exec(m.filed)?.[1]));
    expect.soft(percent[1]! > percent[0]! && percent[2]! >= percent[1]!, `share filed by the app rises: ${percent.join(", ")}`).toBe(true);

    await app.goto("/investments");
    await app.page.getByRole("tablist", { name: "Records" }).getByRole("tab", { name: "Deposits" }).click();
    await soft(see(app.page.getByRole("button", { name: /^Matched, / })).toHaveCount(3));
    await app.goto("/?month=2025-03");
    await app.page.getByRole("tab", { name: "Auto-filing" }).click();
    for (const month of ["January", "February", "March"]) {
      await soft(see(app.page.getByRole("tabpanel").getByRole("button", { name: new RegExp(`${month} 2025`) })).toBeVisible());
    }
    expect(app.external).toEqual([]);
    expect(app.errors).toEqual([]);
  }, 100_000);
});
