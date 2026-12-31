import { describe, expect, it } from "vitest";
import type { ParsedTigerStatement } from "../shared/types";
import { tigerFront, TigerPage } from "./fixtures";
import { checkStatement, parsePages } from "./index";
import { zonedToUtc } from "./time";

const failed = (s: ParsedTigerStatement) => checkStatement(s).filter((c) => !c.ok);

/** Buys 2 + 3 ACME, sells 1, one dividend with tax, one unknown fee, and a sale of USD back to SGD. */
function pages(o: { startingStock?: string; holding?: string } = {}) {
  return [
    tigerFront(o.startingStock),
    new TigerPage(2).title("Cash Report")
      .cash("Base Currency Summary", [["Starting Cash", "0.00"], ["Deposits", "740.00"], ["Rounding Adjustment", "0.01"], ["Ending Cash", "740.01"]])
      .done(),
    new TigerPage(3)
      .cash("USD", [
        ["Starting Cash", "10.00"], ["Commissions", "-2.97"], ["Platform Fees", "-3"], ["Settlement Fees", "-0.01"], ["SEC Fees", "-0.02"], ["GST", "-0.54"],
        ["Net Trades (Purchase)", "-500.50"], ["Net Trades (Sales)", "120.00"], ["FX Trade", "590.00"],
      ]).done(),
    new TigerPage(4)
      .header([["l", 45, ""], ["r", 762, "Total"], ["r", 1000, "Securities"], ["r", 1146, "Fund"]])
      .row("Allowance", "6.00", "6.00", "0").row("Dividends", "4.00", "4.00", "0").row("Withholding Tax", "-1.20", "-1.20", "0").row("Interest", "0.25", "0.25", "0")
      .row("Ending Cash", "222.01", "222.01", "0").row("Ending Settled Cash", "9.99", "9.99", "0")
      .cash("SGD", [["Starting Cash", "0.00"], ["Deposits", "1,000"], ["Withdrawals", "-50"], ["FX Trade", "-767.00"], ["Ending Cash", "183.00"]])
      .done(),
    new TigerPage(5).title("Trades").sub("Forex").forex()
      .row("USD.SGD", "Buy", "600.0000", "1.30000", "-780.00", ["2025-03-07", "19:02:16, US/Eastern"], "2025-03-10", "SGD")
      .row("USD.SGD", "Sell", "-10.0000", "1.30000", "13.00", ["2025-03-10", "05:32:16, US/Eastern"], "2025-03-10", "SGD")
      .row("Total USD.SGD", "", "590.0000", "", "-767.00", "", "", "SGD")
      .sub("Stock").done(),
    new TigerPage(6).stocks()
      .trade(["Acme Holdings", "(ACME)"], "Open", "2", "100.10000", "200.20", ["2025-03-07", "10:00:00"])
      .trade(["Acme Holdings", "(ACME)"], "Open", "3", "100.10000", "300.30", ["2025-03-10", "10:00:00"], ["Settlement Fee:", "-0.01", "Commission:", "-0.99", "Platform Fee:", "-1.00"])
      .trade(["Acme Holdings", "(ACME)"], "Close", "-1", "120.00000", "120.00", ["2025-03-11", "10:00:00"], ["Commission:", "-0.99", "Platform Fee:", "-1.00", "Odd Fee:", "-0.02"])
      .row("Total ACME", "", "", "4", "", "", "-6.00", "-0.54", "", "", "USD")
      .note("We use FIFO.", "Another remark.").done(),
    new TigerPage(7).title("Deposits & Withdrawals").simple()
      .row("2025-03-06", "Deposit", "1,000.00", "SGD").row("2025-03-20", "Withdrawal", "-50.00", "SGD").row("", "Total", "950.00", "SGD")
      .title("Dividends").simple().row("2025-03-25", "Cash Dividend (ACME)", "4.00", "USD")
      .title("Withholding Tax").simple().row("2025-03-25", "Withholding Tax (ACME)", "-1.20", "USD")
      .title("Allowance").done(),
    new TigerPage(8).simple().row("2025-03-07", "Order Rebate", "6.00", "USD").row("", "Total(In Base)", "6.00", "USD")
      .title("Holdings").sub("Stock").holdings().row(["Acme Holdings", "(ACME)"], o.holding ?? "4", "1.0", "USD").row("Total(In Base)", o.holding ?? "4", "", "USD")
      .title("Securities Lending").simple().row("2025-03-25", "Lent shares", "0.00", "USD").done(),
  ];
}
const parse = (o = {}) => parsePages(pages(o)) as ParsedTigerStatement;

describe("Tiger Brokers", () => {
  const s = parse();

  it("reconciles every currency, with sells, dividends, tax and an unknown line", () => {
    expect(failed(s)).toEqual([]);
    expect(s.cash.map((c) => [c.currency, c.startingCents, c.endingCents])).toEqual([["USD", 1000, 22201], ["SGD", 0, 18300]]);
    expect(checkStatement(s).find((c) => c.id === "reconcile-USD")!.message).toContain("Interest 0.25");
    expect(s.accountNumber).toBe("10000001");
  });
  it("rebuilds wrapped trades, stacked fees and sides", () => {
    expect(s.trades.map((t) => [t.side, t.shares, t.amountCents, t.commissionCents, t.platformFeeCents, t.settlementFeeCents, t.otherFeeCents, t.gstCents])).toEqual([
      ["buy", "2", 20020, 99, 100, 0, 0, 18], ["buy", "3", 30030, 99, 100, 1, 0, 18], ["sell", "1", 12000, 99, 100, 0, 2, 18],
    ]);
    expect(s.trades[0]).toMatchObject({ ticker: "ACME", name: "Acme Holdings", price: "100.1", settleDate: "2025-04-01", usDate: "2025-03-07" });
    expect(s.warnings.map((w) => w.message)).toEqual([expect.stringContaining('"Odd Fee" (0.02)')]);
  });
  it("follows daylight saving, which started on 9 March 2025", () => {
    expect(s.trades.map((t) => t.tradedAt)).toEqual(["2025-03-07T15:00:00Z", "2025-03-10T14:00:00Z", "2025-03-11T14:00:00Z"]);
    expect(zonedToUtc("2026-11-01", "00:30:00", "America/New_York")).toBe("2026-11-01T04:30:00Z");
    expect(zonedToUtc("2026-11-01", "01:30:00", "America/New_York")).toBe("2026-11-01T05:30:00Z");
    expect(zonedToUtc("2026-11-01", "02:30:00", "America/New_York")).toBe("2026-11-01T07:30:00Z");
  });
  it("signs conversions by direction", () => {
    expect(s.fx.map((f) => [f.sgdOutCents, f.usdInCents, f.usdQuantity, f.rate])).toEqual([[78000, 60000, "600", "1.3"], [-1300, -1000, "-10", "1.3"]]);
  });
  it("reads transfers, rebates, dividends and holdings", () => {
    expect(s.cashMoves.map((m) => [m.kind, m.amountCents])).toEqual([["deposit", 100000], ["withdrawal", 5000]]);
    expect(s.rebates).toMatchObject([{ date: "2025-03-07", type: "Order Rebate", amountCents: 600 }]);
    expect(s.dividends).toEqual([{ seq: 1, date: "2025-03-25", ticker: "ACME", currency: "USD", grossCents: 400, taxCents: 120, netCents: 280 }]);
    expect(s.holdings).toEqual([{ ticker: "ACME", name: "Acme Holdings", shares: "4", currency: "USD" }]);
  });
  it("returns a section it does not know", () => {
    expect(s.unknownSections).toEqual([{ title: "Securities Lending", page: 8, text: expect.stringContaining("Lent shares") }]);
  });

  it("explains shares held before the period, and warns when there cannot have been any", () => {
    const more = parse({ startingStock: "500.00", holding: "9" });
    expect(failed(more)).toEqual([]);
    expect(checkStatement(more).find((c) => c.id === "shares-ACME")!.message).toContain("5 must have been held before");
    expect(more.warnings.some((w) => w.message.includes("No stock was held"))).toBe(false);
    expect(parse({ holding: "9" }).warnings.some((w) => w.message.includes("No stock was held"))).toBe(true);
    expect(failed(parse({ holding: "3" })).map((c) => c.id)).toEqual(["shares-ACME"]);
  });
  it("names an edited trade or conversion", () => {
    const t = parse();
    t.trades[1]!.amountCents += 1000;
    expect(failed(t).filter((c) => c.rowSeq).map((c) => [c.id, c.rowSeq])).toEqual([["trade-rows", 2]]);
    expect(failed(t).map((c) => c.id)).toContain("reconcile-USD");
    const f = parse();
    f.fx[0]!.sgdOutCents += 1000;
    expect(failed(f).filter((c) => c.rowSeq).map((c) => [c.id, c.rowSeq])).toEqual([["fx-rows", 1]]);
  });
  it("catches an edited fee, deposit, rebate and dividend", () => {
    const ids = (edit: (s: ParsedTigerStatement) => void) => {
      const x = parse();
      edit(x);
      return failed(x).map((c) => c.id);
    };
    expect(ids((x) => (x.trades[0]!.gstCents += 1))).toEqual(["reconcile-USD", "gst-USD"]);
    expect(ids((x) => (x.cashMoves[0]!.amountCents += 1))).toEqual(["reconcile-SGD", "moves-SGD"]);
    expect(ids((x) => x.rebates.pop())).toEqual(["reconcile-USD", "rebates-USD"]);
    expect(ids((x) => (x.dividends[0]!.taxCents = 0))).toEqual(["reconcile-USD", "tax-USD"]);
  });
});

/** The layout of a statement over several months: rows cut by the page end, sales, and the wide dividend table. */
describe("Tiger Brokers, rows over a page break and paid dividends", () => {
  const dividends = (p: TigerPage) => p.title("Dividends").header([
    ["l", 45, "Date"], ["r", 147, "Product"], ["r", 287, "Symbol"], ["r", 417, "Dividend Reinvestment Plan"], ["r", 567, "Quantity/Gross Rate"], ["r", 650, "Phase"],
    ["r", 720, "Record Date"], ["r", 793, "Payment Date"], ["r", 871, "Cash Dividends"], ["r", 915, "Shares"], ["r", 1015, "Fees & Tax"], ["r", 1094, "Net Cash Value"], ["r", 1146, "Currency"],
  ]);
  const read = (net = "0.00/7.70", soldFee = "-0.01") => parsePages([
    tigerFront(),
    new TigerPage(2).title("Cash Report")
      .cash("USD", [["Starting Cash", "0.00"], ["Commissions", "-2.97"], ["Platform Fees", "-3"], ["GST", "-0.54"], ["SEC Fees", "-0.01"], ["Dividends", "11.00"], ["Withholding Tax", "-3.3"],
        ["Net Trades (Purchase)", "-210.00"], ["Net Trades (Sales)", "101.00"], ["FX Trade", "300.00"], ["Ending Cash", "192.18"]])
      .cash("SGD", [["Starting Cash", "0.00"], ["Deposits", "500"], ["FX Trade", "-390.00"], ["Ending Cash", "110.00"]]).done(),
    new TigerPage(3).title("Trades").sub("Forex").forex()
      .row("USD.SGD", "Buy", "100.0000", "1.30000", "-130.00", ["2025-03-07", "05:32:16, US/Eastern"], "2025-03-07", "SGD")
      .row("", "", "", "", "", "2025-03-12", "", "").done(),
    new TigerPage(4).forex()
      .row("USD.SGD", "Buy", "200.0000", "1.30000", "-260.00", "05:35:22, US/Eastern", "2025-03-12", "SGD")
      .row("Total USD.SGD", "", "300.0000", "", "-390.00", "", "", "SGD")
      .sub("Stock").stocks()
      .trade(["Acme Holdings", "(ACME)"], "Open", "1", "100.00000", "100.00", ["2025-03-12", "10:00:00"])
      .row(["Acme Holdings", "(ACME)"], "US", "Close", "-1", "101.00000", "-101.00", ["SEC Fee: -0.01", "Commission:", "-0.99"], "-0.18", ["2025-03-13", "10:00:00, US"], "2025-", "USD").done(),
    new TigerPage(5).stocks()
      .row("", "", "", "", "", "", ["Platform Fee:", "-1.00"], "", "/Eastern", "03-14", "")
      .trade(["Acme Holdings", "(ACME)"], "Open", "1", "110.00000", "110.00", ["2025-03-14", "10:00:00"])
      .row("Total ACME", "", "", "1", "", "109.00", soldFee === "-0.01" ? "-5.98" : "-9.99", "-0.54", "", "", "USD").done(),
    dividends(new TigerPage(6).title("Deposits & Withdrawals").simple().row("2025-03-06", "Deposit", "500.00", "SGD").row("", "Total", "500.00", "SGD")
      .title("Holdings").sub("Stock").holdings().row(["Acme Holdings", "(ACME)"], "1", "1.0", "USD"))
      .row("2025-03-20", "Stock", ["Acme Holdings", "(ACME)"], "", ["Quantity: 10", "Gross Rate: 1.100000/Share"], "Paid", "2025-03-14", "2025-03-20", "11.00", "0", "Dividend tax: 3.30", "7.70", "USD")
      .row("2025-04-20", "Stock", ["Acme Holdings", "(ACME)"], "", ["Quantity: 10", "Gross Rate: 1.200000/Share"], "Accrued", "2025-03-30", "2025-04-20", "12.00", "0", "Dividend tax: 3.60", "8.40", "USD")
      .row("", "", "Total(In Base)", "", "", "Accruals/Paid", "", "", "", "", "", net, "USD").done(),
  ]) as ParsedTigerStatement;

  it("joins a conversion and a sale cut in two", () => {
    const s = read();
    expect(s.fx.map((f) => [f.usDate, f.usdInCents, f.sgdOutCents])).toEqual([["2025-03-07", 10000, 13000], ["2025-03-12", 20000, 26000]]);
    expect(s.trades.map((t) => [t.side, t.usDate, t.amountCents, t.settleDate])).toEqual([
      ["buy", "2025-03-12", 10000, "2025-04-01"], ["sell", "2025-03-13", 10100, "2025-03-14"], ["buy", "2025-03-14", 11000, "2025-04-01"],
    ]);
    expect(s.trades[1]).toMatchObject({ ticker: "ACME", commissionCents: 99, platformFeeCents: 100, otherFeeCents: 1, gstCents: 18 });
  });

  it("reads paid dividends with their tax and leaves out those only announced", () => {
    expect(read().dividends).toEqual([{ seq: 1, date: "2025-03-20", ticker: "ACME", currency: "USD", grossCents: 1100, taxCents: 330, netCents: 770 }]);
  });

  it("has nothing to warn about and passes every check, and notices totals that differ", () => {
    const s = read();
    expect(s.warnings).toEqual([]);
    expect(failed(s)).toEqual([]);
    expect(read("0.00/7.71").warnings.map((w) => w.message)).toEqual([expect.stringContaining("net total of the dividends")]);
    expect(read("0.00/7.70", "x").warnings.map((w) => w.message)).toEqual([expect.stringContaining("fees of the ACME trades")]);
  });
});
