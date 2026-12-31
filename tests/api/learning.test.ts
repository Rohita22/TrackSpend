/** Learning behaviour with made-up statements. Each test uses its own merchants and month. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { client } from "../helpers/api";
import { API_ENABLED, startServer, type Server } from "../helpers/server";
import { atm, card, dbsCard, dbsPdf, interest, ocbcPdf, payNowPerson, rebate, toTiger, type Row } from "../helpers/statements";

describe.skipIf(!API_ENABLED)("learning", () => {
  let server: Server;
  const api = client(() => server);
  beforeAll(async () => { server = await startServer(); }, 60_000);
  afterAll(async () => server?.stop());

  const ocbc = (month: string, rows: Row[]) => api.importPdf(ocbcPdf({ month, opening: 1_000_000, rows }));
  const normal = (categoryId: number) => ({ categoryId, treatment: "normal" as const });

  it("filing a merchant once auto-files the rest of the upload and the next one", async () => {
    const food = await api.category("Food & Drinks");
    await ocbc("2025-01", [1, 2, 3, 4].map((d) => card(`2025-01-0${d}`, "ZEBRA NOODLE HOUSE", 500 + d)));
    const rows = await api.rows("ZEBRA NOODLE");
    expect(rows.map((t) => t.status)).toEqual(Array(4).fill("unreviewed"));
    const { alsoFiled, queue } = await api.file(rows[0]!.id, normal(food));
    expect(alsoFiled).toHaveLength(3);
    for (const t of alsoFiled) expect(t.reason).toBeTruthy();
    expect(queue.cards.filter((c) => c.tx.rawText.includes("ZEBRA NOODLE"))).toEqual([]);

    const next = await ocbc("2025-02", [card("2025-02-03", "ZEBRA NOODLE HOUSE", 777)]);
    expect(next.autoFiled.map((t) => [t.categoryId, t.filedBy])).toEqual([[food, "auto"]]);
    expect(next.autoFiled[0]!.reason).toContain("Food & Drinks");
  });

  it("a merchant filed from OCBC is auto-filed from DBS", async () => {
    const shopping = await api.category("Shopping");
    await ocbc("2025-03", [card("2025-03-02", "QUOKKA STATIONERY", 1200)]);
    await api.file((await api.rows("QUOKKA"))[0]!.id, normal(shopping));
    const dbs = await api.importPdf(dbsPdf({ month: "2025-03", opening: 50_000, rows: [dbsCard("2025-03-09", "QUOKKA STATIONERY", 900)] }));
    expect(dbs.autoFiled.map((t) => t.categoryId)).toEqual([shopping]);
    expect(new Set((await api.rows("QUOKKA")).map((t) => t.merchantId)).size).toBe(1);
  });

  it("never auto-files a person, even after 10 identical payments or a rule", async () => {
    const family = await api.category("Family & Friends");
    const pay = (month: string, day: number) => payNowPerson(`${month}-${String(day).padStart(2, "0")}`, "PERSON PLACEHOLDER", 1000);
    await ocbc("2025-04", Array.from({ length: 10 }, (_, i) => pay("2025-04", i + 1)));
    for (let done = 0; done < 10; done++) {
      const open = (await api.rows("PERSON PLACEHOLDER")).filter((t) => t.status === "unreviewed");
      expect(open).toHaveLength(10 - done);
      expect(open[0]!.merchantKind).toBe("person");
      expect((await api.file(open[0]!.id, normal(family))).alsoFiled).toEqual([]);
    }
    const merchantId = (await api.rows("PERSON PLACEHOLDER"))[0]!.merchantId!;
    // A rule may be refused; if accepted it must still not auto-file.
    await api.raw("PUT", `/api/merchants/${merchantId}/rules/out`, { categoryId: family, treatment: "normal" });
    const next = await ocbc("2025-05", [pay("2025-05", 1)]);
    expect(next.autoFiled).toEqual([]);
    expect(next.unreviewed).toBe(1);
  });

  it("'Just this one' does not affect future imports, 'Always' does", async () => {
    const [food, shopping, other] = [await api.category("Food & Drinks"), await api.category("Shopping"), await api.category("Miscellaneous")];
    await ocbc("2025-06", [card("2025-06-02", "WOMBAT BAKEHOUSE", 300)]);
    const first = (await api.rows("WOMBAT"))[0]!;
    await api.file(first.id, normal(food));

    await api.patch(first.id, { categoryId: shopping, scope: "once" });
    const second = await ocbc("2025-07", [card("2025-07-02", "WOMBAT BAKEHOUSE", 310)]);
    expect(second.autoFiled.map((t) => t.categoryId)).toEqual([food]);

    await api.patch(second.autoFiled[0]!.id, { categoryId: other, scope: "always" });
    const third = await ocbc("2025-08", [card("2025-08-02", "WOMBAT BAKEHOUSE", 320)]);
    expect(third.autoFiled.map((t) => t.categoryId)).toEqual([other]);
    // Past rows change only when asked to.
    expect((await api.rows("WOMBAT"))[0]!.categoryId).toBe(shopping);
  });

  it("asks when a merchant was filed two ways, with the latest choice pre-selected", async () => {
    const [food, gifts] = [await api.category("Food & Drinks"), await api.category("Gifts")];
    const visit = (m: string) => ocbc(m, [card(`${m}-02`, "NARWHAL GIFT CAFE", 800)]);
    const latest = async () => (await api.rows("NARWHAL")).at(-1)!;
    await visit("2025-09");
    const merchantId = (await latest()).merchantId!;
    // "Always ask" is the way to build a mixed history from two real reviews.
    await api.call("PATCH", `/api/merchants/${merchantId}`, { alwaysAsk: true });
    await api.file((await latest()).id, normal(food));
    expect((await visit("2025-10")).autoFiled).toEqual([]);
    await api.file((await latest()).id, normal(gifts));
    await api.call("PATCH", `/api/merchants/${merchantId}`, { alwaysAsk: false });
    expect((await visit("2025-11")).autoFiled).toEqual([]);
    const asked = (await api.queue()).cards.find((c) => c.tx.merchantId === merchantId)!;
    expect(asked.suggestedCategoryId).toBe(gifts);
  });

  it("asks about a completely new merchant with nothing selected", async () => {
    await ocbc("2025-12", [card("2025-12-02", "XYLOPHONE REPAIRS", 4200)]);
    const found = (await api.queue()).cards.find((c) => c.tx.rawText.includes("XYLOPHONE"))!;
    expect(found.suggestedCategoryId).toBeNull();
    expect(found.reason).toBeTruthy();
  });

  it("auto-files system types and Tiger Brokers", async () => {
    const summary = await ocbc("2026-01", [
      atm("2026-01-02", 6000),
      interest("2026-01-03", 451),
      rebate("2026-01-04", 21),
      { date: "2026-01-05", type: "CCY CONVERSION FEE", details: ["FOR: 11.00 SGD"], out: 31 },
      toTiger("2026-01-06", 100_000),
    ]);
    const [cash, earned, fees, invest] = [
      await api.category("Cash"), await api.category("Interest & Cashback", "income"),
      await api.category("Fees"), await api.category("Investment"),
    ];
    expect(summary.unreviewed).toBe(0);
    const byAmount = Object.fromEntries(summary.autoFiled.map((t) => [t.amountCents, [t.categoryId, t.treatment]]));
    expect(byAmount).toEqual({
      6000: [cash, "normal"], 451: [earned, "normal"], 21: [earned, "normal"],
      31: [fees, "normal"], 100_000: [invest, "investment"],
    });
  });

  it("reports the share auto-filed per month", async () => {
    const d = await api.dashboard("all", "2025-02-01", "2025-02-28");
    expect(d.months.find((m) => m.month === "2025-02")?.autoFiledPercent).toBe(100);
    expect(d.months.find((m) => m.month === "2025-01")?.autoFiledPercent).toBe(75);
  });
});
