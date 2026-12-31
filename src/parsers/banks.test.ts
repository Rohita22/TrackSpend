import { describe, expect, it } from "vitest";
import type { ParsedBankStatement } from "../shared/types";
import { at, dbsPage, ocbcPage, page, type OcbcRow } from "./fixtures";
import { checkStatement, detectType, findDuplicates, parsePages } from "./index";

const bank = (pages: Parameters<typeof parsePages>[0]) => parsePages(pages) as ParsedBankStatement;
const failed = (s: ParsedBankStatement) => checkStatement(s).filter((c) => !c.ok);
const kopi = (bal: string, more: Partial<OcbcRow> = {}): OcbcRow => ({ d: "05 MAR", type: "NETS QR", out: "3.00", bal, text: ["10000001", "NETS QR PURCHASE", "KOPI CORNER"], ...more });

describe("OCBC", () => {
  const rows: OcbcRow[] = [
    { d: "02 MAR", v: "03 MAR", type: "DEBIT PURCHASE", out: "10.00", bal: "990.00", text: ["28/02/25", "xx-1234 NOODLE", "HOUSE", "S"] },
    kopi("987.00"), kopi("984.00"),
    { d: "06 MAR", type: "POS PURCHASE|NETS", out: "1,000.00", bal: "-16.00", text: ["MADE UP SHOP", "D"] },
    { d: "07 MAR", type: "MYSTERY CREDIT", in: "116.00", bal: "100.00" },
  ];
  const s = bank([ocbcPage(1, [{ bf: "1,000.00" }, ...rows, { cf: "100.00", totals: ["1,016.00", "116.00"] }])]);
  const a = s.accounts[0]!;

  it("reads rows, dates, types and totals", () => {
    expect(s.warnings).toEqual([]);
    expect(a).toMatchObject({ accountNumber: "111222333001", accountName: "OCBC TEST ACCOUNT", periodStart: "2025-03-01", periodEnd: "2025-03-31", openingCents: 100000, closingCents: 10000, printedWithdrawalsCents: 101600, printedDepositsCents: 11600 });
    expect(a.rows[0]).toMatchObject({ seq: 1, date: "2025-03-02", valueDate: "2025-03-03", purchaseDate: "2025-02-28", direction: "out", amountCents: 1000, balanceCents: 99000, rawText: "DEBIT PURCHASE\n28/02/25\nxx-1234 NOODLE\nHOUSE\nS" });
    expect(a.rows[3]).toMatchObject({ bankType: "POS PURCHASE NETS", knownType: true, balanceCents: -1600 });
    expect(failed(s)).toEqual([]);
  });
  it("keeps unknown types, and two identical purchases on one day", () => {
    expect(a.rows[4]).toMatchObject({ bankType: "MYSTERY CREDIT", knownType: false, direction: "in", amountCents: 11600 });
    expect(a.rows.slice(1, 3).map((r) => r.amountCents)).toEqual([300, 300]);
  });

  it("joins a description over a page break, a legend page and side text", () => {
    const legend = page(2, [at(52, 68, "TRANSACTION CODE"), at(126, 68, "DESCRIPTION"), at(52, 100, "ATM PAYMENT"), at(126, 100, "Automated Teller Machine Payment")]);
    const split = bank([
      ocbcPage(1, [{ bf: "100.00" }, { d: "05 MAR", type: "DEBIT PURCHASE", out: "4.00", bal: "96.00", text: ["04/03/25", "xx-1234 LONG"] }]),
      legend,
      ocbcPage(3, [{ more: ["SHOP NAME", "S"] }, kopi("93.00"), { cf: "93.00", totals: ["7.00", "0.00"] }]),
    ]);
    expect(split.warnings).toEqual([]);
    expect(split.accounts[0]!.rows.map((r) => r.rawText)).toEqual(["DEBIT PURCHASE\n04/03/25\nxx-1234 LONG\nSHOP NAME\nS", "NETS QR\n10000001\nNETS QR PURCHASE\nKOPI CORNER"]);
    expect(failed(split)).toEqual([]);
  });

  it("takes the right year from December to January", () => {
    const d = (r: string, v: string, bal: string): OcbcRow => ({ d: r, v, type: "NETS QR", out: "1.00", bal });
    const dates = (period: string, list: OcbcRow[]) => bank([ocbcPage(1, [{ bf: "10.00" }, ...list, { cf: list.at(-1)!.bal }], period)]).accounts[0]!.rows.map((r) => [r.date, r.valueDate]);
    expect(dates("15 DEC 2025 TO 14 JAN 2026", [d("31 DEC", "02 JAN", "9.00"), d("03 JAN", "03 JAN", "8.00")])).toEqual([["2025-12-31", "2026-01-02"], ["2026-01-03", "2026-01-03"]]);
    expect(dates("1 DEC 2025 TO 31 DEC 2025", [d("31 DEC", "02 JAN", "9.00")])).toEqual([["2025-12-31", "2026-01-02"]]);
    expect(dates("1 JAN 2026 TO 31 JAN 2026", [d("01 JAN", "31 DEC", "9.00")])).toEqual([["2026-01-01", "2025-12-31"]]);
  });

  it("keeps a row booked just outside the month in its own statement's month", () => {
    const read = (period: string, d: string, v: string) => {
      const s = bank([ocbcPage(1, [{ bf: "10.00" }, { d, v, type: "INTEREST CREDIT", in: "1.00", bal: "11.00" }, { cf: "11.00" }], period)]);
      return [s.accounts[0]!.rows[0]!.date, s.warnings.filter((w) => w.message.includes("outside")).length];
    };
    expect(read("1 JAN 2026 TO 31 JAN 2026", "01 FEB", "31 JAN")).toEqual(["2026-01-31", 0]);
    expect(read("1 JUN 2026 TO 30 JUN 2026", "31 MAY", "02 JUN")).toEqual(["2026-06-02", 0]);
    expect(read("1 DEC 2025 TO 31 DEC 2025", "01 JAN", "31 DEC")).toEqual(["2025-12-31", 0]);
    expect(read("1 JAN 2026 TO 31 JAN 2026", "31 DEC", "02 JAN")).toEqual(["2026-01-02", 0]);
    // Neither date fits, so it is still pointed out.
    expect(read("1 JAN 2026 TO 31 JAN 2026", "05 MAR", "05 MAR")).toEqual(["2026-03-05", 1]);
  });

  it("links a conversion fee only when one purchase next to it matches", () => {
    const fee = (bal: string): OcbcRow => ({ d: "09 MAR", type: "CCY CONVERSION FEE", out: "0.10", bal, text: ["FOR: 11.00 SGD"] });
    const buy = (out: string, bal: string, text: string[] = []): OcbcRow => ({ d: "09 MAR", type: "DEBIT PURCHASE", out, bal, text: ["08/03/25", "xx-1234 WEB SHOP", ...text] });
    const links = (list: OcbcRow[]) => bank([ocbcPage(1, [{ bf: "100.00" }, ...list, { cf: list.at(-1)!.bal }])]).accounts[0]!.rows.map((r) => r.feeForSeq);
    expect(links([fee("99.90"), buy("11.00", "88.90")])).toEqual([2, null]);
    expect(links([buy("11.00", "89.00"), fee("88.90"), buy("11.00", "77.90")])).toEqual([null, null, null]);
    expect(links([fee("99.90"), buy("12.00", "87.90")])).toEqual([null, null]);
  });

  it("stores the original currency when it is printed", () => {
    const r = bank([ocbcPage(1, [{ bf: "100.00" }, { d: "09 MAR", type: "DEBIT PURCHASE", out: "7.50", bal: "92.50", text: ["08/03/25", "xx-1234 KEDAI MAKAN", "MYR 25.00"] }, { cf: "92.50" }])]).accounts[0]!.rows[0]!;
    expect(r).toMatchObject({ originalCurrency: "MYR", originalAmount: "25", amountCents: 750 });
  });

  it("warns about text it cannot place, and refuses a statement with no end", () => {
    const p = ocbcPage(1, [{ bf: "10.00" }, { cf: "10.00" }]);
    p.items.push(at(300, 300, "STRAY WORDS"));
    expect(bank([p]).warnings.map((w) => w.text)).toContain("STRAY WORDS");
    expect(() => bank([ocbcPage(1, [{ bf: "10.00" }, kopi("7.00")])])).toThrow(/closing balance/);
  });
});

describe("DBS", () => {
  const s = bank([
    dbsPage(1, [
      { account: "Test Savings Account", number: "001-000001-0" }, { currency: "SINGAPORE DOLLAR" }, { bf: "SGD 100.00" },
      { d: "03/03/2025", out: "12.50", bal: "87.50", text: ["Debit Card Transaction", "MADE UP CAFE SI SG 28FEB", "VALUE DATE : 04/03/2025"] },
      { d: "05/03/2025", in: "1,000.00", bal: "1,087.50", text: ["Advice Funds Transfer", "IB:FIRST LINE"] },
    ]),
    dbsPage(2, [
      { account: "Test Savings Account", number: "001-000001-0" }, { currency: "SINGAPORE DOLLAR" }, { bf: "SGD 1,087.50" }, { more: ["SECOND LINE"] },
      { d: "31/03/2025", bal: "1,087.50" }, { total: ["12.50", "1,000.00", "1,087.50"], code: "SGD" },
      { currency: "US DOLLAR" }, { bf: "USD 5.00" }, { d: "07/03/2025", out: "2.00", bal: "3.00", text: ["Cash Withdrawal"] },
      { d: "31/03/2025", bal: "3.00" }, { total: ["2.00", "0.00", "3.00"], code: "USD" },
      { account: "Other Account", number: "002-000002-0" }, { currency: "SINGAPORE DOLLAR" }, { bf: "SGD 0.00" }, { total: ["0.00", "0.00", "0.00"], code: "SGD" },
    ]),
  ]);

  it("handles several accounts and currencies over pages", () => {
    expect(s.warnings).toEqual([]);
    expect(s.accounts.map((a) => [a.accountNumber, a.currency, a.openingCents, a.closingCents, a.rows.length])).toEqual([
      ["0010000010", "SGD", 10000, 108750, 2], ["0010000010", "USD", 500, 300, 1], ["0020000020", "SGD", 0, 0, 0],
    ]);
    expect(failed(s)).toEqual([]);
  });
  it("reads withdrawals, card dates, value dates and wrapped text", () => {
    const [first, second] = s.accounts[0]!.rows;
    expect(first).toMatchObject({ direction: "out", amountCents: 1250, purchaseDate: "2025-02-28", valueDate: "2025-03-04", knownType: true });
    expect(second).toMatchObject({ direction: "in", amountCents: 100000, rawText: "Advice Funds Transfer\nIB:FIRST LINE\nSECOND LINE" });
  });
  it("works out a balance that is not printed, and says so", () => {
    const t = bank([dbsPage(1, [
      { account: "Test Account", number: "001-000001-0" }, { currency: "SINGAPORE DOLLAR" }, { bf: "SGD 10.00" },
      { d: "03/03/2025", out: "1.00", text: ["GIRO"] }, { d: "03/03/2025", out: "2.00", bal: "7.00", text: ["GIRO"] }, { total: ["3.00", "0.00", "7.00"], code: "SGD" },
    ])]);
    expect(t.accounts[0]!.rows.map((r) => r.balanceCents)).toEqual([900, 700]);
    expect(t.warnings).toHaveLength(1);
    expect(failed(t)).toEqual([]);
  });
});

describe("balance check", () => {
  const good = () => bank([ocbcPage(1, [
    { bf: "100.00" }, kopi("97.00"), kopi("94.00"), kopi("104.00", { out: undefined, in: "10.00" }), kopi("101.00"), { cf: "101.00", totals: ["9.00", "10.00"] },
  ])]);
  const culprits = (s: ParsedBankStatement) => failed(s).filter((c) => c.rowSeq !== null).map((c) => c.rowSeq);

  it("names the one row with an altered amount", () => {
    for (const n of [0, 1, 2, 3]) {
      const s = good();
      s.accounts[0]!.rows[n]!.amountCents += 500;
      expect(culprits(s)).toEqual([n + 1]);
      expect(failed(s).find((c) => c.rowSeq)!.message).toContain(`Row ${n + 1} `);
      expect(failed(s).some((c) => c.id === "balance-0")).toBe(true);
    }
  });
  it("names the row with an altered balance, not the one after it", () => {
    for (const n of [0, 1, 2, 3]) {
      const s = good();
      s.accounts[0]!.rows[n]!.balanceCents += 500;
      expect(culprits(s)).toEqual([n + 1]);
      expect(failed(s).find((c) => c.rowSeq)!.message).toContain("should leave a balance");
    }
  });
  it("names the row with the wrong direction, and the row after a missing one", () => {
    const s = good();
    s.accounts[0]!.rows[1]!.direction = "in";
    expect(culprits(s)).toEqual([2]);
    const t = good();
    t.accounts[0]!.rows.splice(1, 1);
    expect(culprits(t)).toEqual([3]);
  });
  it("notices rows missing at the end", () => {
    const s = good();
    s.accounts[0]!.rows.pop();
    expect(failed(s).map((c) => c.id)).toEqual(["balance-0", "closing-0", "withdrawals-0"]);
  });
});

describe("duplicates", () => {
  const rows = bank([ocbcPage(1, [{ bf: "100.00" }, kopi("97.00"), kopi("94.00"), { d: "06 MAR", type: "NETS QR", in: "3.00", bal: "97.00" }, kopi("94.00"), { cf: "94.00" }])]).accounts[0]!.rows;
  const saved = (list: typeof rows, from: number) => list.map((r, i) => ({ ...r, id: from + i }));

  it("matches an overlap and keeps the rest", () => {
    expect(findDuplicates(rows, saved(rows.slice(0, 2), 50))).toEqual([{ rowSeq: 1, existingTxId: 50 }, { rowSeq: 2, existingTxId: 51 }]);
    expect(findDuplicates(rows, saved(rows, 50))).toHaveLength(4);
  });
  it("lets one saved row absorb only one identical new row", () => {
    // Rows 2 and 4 are the same in every field.
    expect(findDuplicates(rows, saved([rows[1]!], 7))).toEqual([{ rowSeq: 2, existingTxId: 7 }]);
  });
  it("does not match a different balance or a row added by hand", () => {
    expect(findDuplicates(rows, [{ ...rows[0]!, id: 1, balanceCents: 1 }, { ...rows[0]!, id: 2, balanceCents: null, rawText: "" }])).toEqual([]);
  });
});

it("tells the types apart", () => {
  expect(detectType([ocbcPage(1, [{ bf: "1.00" }])])).toBe("ocbc");
  expect(detectType([dbsPage(1, [{ account: "Test", number: "001-000001-0" }])])).toBe("dbs");
  expect(detectType([page(1, [])])).toBe("picture");
  expect(detectType([page(1, [at(40, 100, "A letter that mentions OCBC, DBS and Tiger Brokers but is not a statement.")])])).toBeNull();
});
