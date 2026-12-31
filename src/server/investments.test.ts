import { describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { useTempDirs } from "@/db/testing";
import { addInvestment, editInvestment, investments, matchByHand, removeInvestment } from "./investments";
import { investmentNew } from "./schemas";
import { arrive, row } from "./testing";

useTempDirs();

const add = (table: "trades" | "deposits" | "rebates" | "fx" | "dividends", fields: object) =>
  addInvestment(getDb(), table, investmentNew(table).parse(fields) as Record<string, unknown>);
const trade = (day: string, ticker: string, side: "buy" | "sell", shares: string, price: string, fee = 0) =>
  add("trades", { tradedAt: `${day}T15:00:00Z`, ticker, side, shares, price, commissionCents: fee });

describe("investments", () => {
  it("sells the oldest shares first, with fractions", () => {
    trade("2026-01-05", "abc", "buy", "1.5", "10", 100);
    trade("2026-01-06", "ABC", "buy", "2", "20", 100);
    trade("2026-01-07", "ABC", "sell", "2.25", "30", 100);
    trade("2026-01-08", "XYZ", "buy", "1", "8.75");
    const d = investments(getDb());
    // 0.75 of the 1.5 @ 10 and all of the 2 @ 20 go out: 1.25 shares of the second lot stay.
    expect(d.tickers[0]).toMatchObject({ ticker: "ABC", shares: "1.25", investedCents: 2500, avgPrice: "20.00", feesCents: 300, buys: 2, percent: 74.1 });
    expect(d.tickers[1]).toMatchObject({ ticker: "XYZ", investedCents: 875, percent: 25.9 });
    expect(d.charts.investedOverTime.map((p) => p.cents)).toEqual([1500, 5500, 2500, 3375]);
  });

  it("adds up cash, fees and rebates, and fills a rebate ticker only when one was traded that day", () => {
    add("deposits", { date: "2026-02-02", amountCents: 100000 });
    add("fx", { tradedAt: "2026-02-03T15:00:00Z", sgdOutCents: 60000, usdInCents: 46000 });
    trade("2026-02-03", "ABC", "buy", "1", "100", 200);
    trade("2026-02-04", "ABC", "buy", "1", "100", 0);
    trade("2026-02-04", "XYZ", "buy", "1", "50", 0);
    for (const date of ["2026-02-03", "2026-02-04", "2026-02-05"]) add("rebates", { date, type: "Order Rebate", amountCents: 300 });
    add("dividends", { date: "2026-03-01", ticker: "ABC", grossCents: 100, taxCents: 30 });
    const d = investments(getDb());
    expect(d.summary).toEqual({
      depositedSgdCents: 100000, convertedSgdCents: 60000, convertedUsdCents: 46000, sgdCashLeftCents: 40000,
      rebatesUsdCents: 900, feesUsdCents: 200, netFeesUsdCents: -700, dividendsUsdCents: 70,
    });
    expect(d.rebates.map((r) => [r.ticker, r.suggestedTicker])).toEqual([["ABC", null], [null, "ABC"], [null, "XYZ"]]);
    expect(d.fx[0]).toMatchObject({ rate: "1.304348" });
  });

  it("defaults the currency and totals each currency only with its own", () => {
    expect(add("deposits", { date: "2026-02-02", amountCents: 1000 })).toMatchObject({ currency: "SGD" });
    expect(add("rebates", { date: "2026-02-02", type: "Coupon Rebate", amountCents: 5 })).toMatchObject({ currency: "USD" });
    add("deposits", { date: "2026-02-03", amountCents: 700, currency: "usd" });
    add("rebates", { date: "2026-02-03", type: "Coupon Rebate", amountCents: 7, currency: "SGD" });
    const sgd = add("trades", { tradedAt: "2026-02-04", ticker: "SG1", side: "buy", shares: "1", price: "3", currency: "SGD" });
    add("dividends", { date: "2026-02-05", ticker: "SG1", grossCents: 20, taxCents: 0, currency: "SGD" });
    const d = investments(getDb());
    expect(d.summary).toMatchObject({
      depositedSgdCents: 1000, rebatesUsdCents: 5, sgdCashLeftCents: 1000 + 7 + 20 - 300, dividendsUsdCents: 0,
    });
    expect(d.tickers).toEqual([]);
    expect(d.charts.depositsPerMonth).toEqual([{ month: "2026-02", sgdCents: 1000 }]);
    editInvestment(getDb(), "trades", sgd.id, { currency: "USD" });
    expect(investments(getDb()).tickers[0]).toMatchObject({ ticker: "SG1", investedCents: 300 });
  });

  it("matches deposits to transfers, closest first, each once, and respects choices made by hand", () => {
    const db = getDb();
    const broker = (date: string) => ({ date, amountCents: 100000, bankType: "FUND TRANSFER", rawText: "FUND TRANSFER\nto TIGER BROKERS" });
    const [a, b] = arrive(db, [broker("2026-04-01"), broker("2026-04-03")]) as [number, number];
    expect(row(db, a).treatment).toBe("investment");
    const first = add("deposits", { date: "2026-04-02", amountCents: 100000 });
    const second = add("deposits", { date: "2026-04-03", amountCents: 100000 });
    const third = add("deposits", { date: "2026-04-10", amountCents: 100000 });
    const matches = () => investments(db).deposits.map((d) => d.match.txId);
    expect(matches()).toEqual([a, b, null]);
    matchByHand(db, first.id, null);
    expect(matches()).toEqual([null, b, null]);
    expect(() => matchByHand(db, third.id, b)).not.toThrow(); // takes over an automatic match
    expect(matches()).toEqual([null, a, b]);
    editInvestment(db, "deposits", second.id, { amountCents: 5 });
    removeInvestment(db, "deposits", third.id);
    expect(matches()).toEqual([null, null]);
  });
});
