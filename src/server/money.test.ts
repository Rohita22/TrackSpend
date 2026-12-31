import { describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { findOrCreateAccount } from "@/db/repo/accounts";
import { addStatementPeriod } from "@/db/repo/imports";
import { savedImport, useTempDirs } from "@/db/testing";
import type { TxFilter } from "@/shared/types";
import { dashboard } from "./dashboard";
import { previousPeriod } from "./dates";
import { arrive, cat, dbs, ocbc, person, row, shop, sum } from "./testing";
import { addTransaction, bulkEdit, candidates, csvText, editTransaction, exportCsv, listTransactions } from "./transactions";

useTempDirs();

/** A busy made-up month over two accounts: splits, paybacks, pass-through, a transfer and an investment. */
function month() {
  const db = getDb();
  const a = ocbc(db);
  const b = dbs(db);
  const [meal, groceries, bus, pay, back, gift, sent, gotTransfer, broker, fromBroker] = arrive(db, [
    { accountId: a, date: "2026-03-02", amountCents: 3000, ...shop("NOODLE HOUSE") },
    { accountId: b, date: "2026-03-02", amountCents: 1001, ...shop("CORNER MART") },
    { accountId: a, date: "2026-03-09", amountCents: 250, ...shop("BUS CO") },
    { accountId: a, date: "2026-03-25", amountCents: 500000, direction: "in", ...shop("ACME PAYROLL") },
    { accountId: b, date: "2026-04-03", amountCents: 1300, ...person("ALEX TAN", "in") },
    { accountId: b, date: "2026-03-11", amountCents: 777, ...person("SAM LEE") },
    { accountId: a, date: "2026-03-12", amountCents: 10000, ...person("JO ONG") },
    { accountId: b, date: "2026-03-12", amountCents: 10000, ...person("JO ONG", "in") },
    { accountId: a, date: "2026-03-15", amountCents: 40000, bankType: "FUND TRANSFER", rawText: "FUND TRANSFER\nto TIGER BROKERS" },
    { accountId: a, date: "2026-03-20", amountCents: 900, direction: "in", ...shop("REFUND CO") },
  ]) as [number, number, number, number, number, number, number, number, number, number];
  const food = cat(db, "Food & Drinks");
  editTransaction(db, meal, { categoryId: food, treatment: "normal", tags: ["trip"], personName: "Alex" });
  editTransaction(db, groceries, {
    categoryId: cat(db, "Groceries"), treatment: "normal",
    splits: [{ categoryId: cat(db, "Groceries"), amountCents: 601 }, { categoryId: food, amountCents: 400 }],
  });
  editTransaction(db, bus, { categoryId: cat(db, "Transport"), treatment: "normal" });
  editTransaction(db, pay, { categoryId: cat(db, "Salary"), treatment: "normal" });
  editTransaction(db, back, {
    treatment: "payback",
    paybackLinks: [{ expenseTxId: meal, amountCents: 1000 }, { expenseTxId: groceries, amountCents: 300 }],
  });
  bulkEdit(db, { ids: [sent], treatment: "pass_through" });
  bulkEdit(db, { ids: [gotTransfer], treatment: "own_transfer" });
  bulkEdit(db, { ids: [fromBroker], treatment: "investment" });
  for (const [accountId, closing] of [[a, 111], [b, 222]] as const) {
    addStatementPeriod(db, {
      importId: savedImport(db, `period-${accountId}`), accountId, periodStart: "2026-03-01", periodEnd: "2026-03-31",
      openingCents: 0, closingCents: closing,
    });
  }
  return { db, a, b, meal, groceries, back, gift, broker, food };
}

describe("money rules", () => {
  it("takes a payback off the expense, in the expense's month, from the other account and later", () => {
    const { db, a, meal, back, food } = month();
    expect(row(db, meal).paybacks).toHaveLength(1);
    const march = { from: "2026-03-01", to: "2026-03-31" };
    expect(sum(db, { ...march, counts: "spent", merchantId: row(db, meal).merchantId! })).toBe(2000);
    expect(sum(db, { from: "2026-04-01", to: "2026-04-30", counts: "in" })).toBe(0);
    expect(dashboard(db, a, march.from, march.to).byCategory.find((c) => c.categoryId === food)!.cents)
      .toBeGreaterThanOrEqual(2000);
    expect(row(db, back).treatment).toBe("payback");
    expect(dashboard(db, "all", "2026-04-01", "2026-04-30").unlinkedPaybackCents).toBe(0);
  });

  it("shares a payback over split parts without losing a cent", () => {
    const { db, food } = month();
    const d = dashboard(db, "all", "2026-03-01", "2026-03-31");
    const groceries = d.byCategory.find((c) => c.categoryId === cat(db, "Groceries"))!.cents;
    const foodCents = d.byCategory.find((c) => c.categoryId === food)!.cents;
    expect(groceries + (foodCents - 2000)).toBe(1001 - 300);
  });

  it("keeps pass-through, transfers and investments out of Spent and Money in", () => {
    const { db } = month();
    const d = dashboard(db, "all", "2026-03-01", "2026-03-31");
    expect(d.headline.spentCents).toBe(2000 + 701 + 250 + 777);
    expect(d.headline.inCents).toBe(500000);
    expect(d.headline.investedCents).toBe(40000 - 900);
    expect(d.unreviewed).toEqual({ count: 1, outCents: 777, inCents: 0 });
    expect(d.byCategory.find((c) => c.categoryId === null)!.cents).toBe(777);
  });

  it("makes every chart value equal to the rows behind it, for all accounts and each one", () => {
    const { db, a, b } = month();
    const range = { from: "2026-03-01", to: "2026-03-31" };
    const views = [dashboard(db, "all", range.from, range.to), dashboard(db, a, range.from, range.to), dashboard(db, b, range.from, range.to)] as const;
    for (const d of views) {
      const base: TxFilter = { ...range, accountId: d.accountId };
      const spent = d.headline.spentCents;
      expect(sum(db, { ...base, counts: "spent" })).toBe(spent);
      expect(sum(db, { ...base, counts: "in" })).toBe(d.headline.inCents);
      expect(sum(db, { ...base, counts: "invested" })).toBe(d.headline.investedCents);
      for (const list of [d.byCategory, d.dailySpend, d.byAccount, d.byPaymentType]) {
        expect(list.reduce((s, x) => s + x.cents, 0)).toBe(spent);
      }
      for (const c of d.byCategory) {
        const filter: TxFilter = c.categoryId === null
          ? { ...base, counts: "spent", status: "unreviewed" }
          : { ...base, counts: "spent", categoryId: c.categoryId };
        expect(sum(db, filter)).toBe(c.cents);
      }
      for (const c of d.incomeByCategory) expect(sum(db, { ...base, counts: "in", categoryId: c.categoryId! })).toBe(c.cents);
      for (const m of d.topMerchants) expect(sum(db, { ...base, counts: "spent", merchantId: m.merchantId })).toBe(m.cents);
      for (const day of d.dailySpend) expect(sum(db, { ...base, counts: "spent", from: day.date, to: day.date })).toBe(day.cents);
      for (const p of d.byPaymentType) expect(sum(db, { ...base, counts: "spent", paymentType: p.paymentType })).toBe(p.cents);
      for (const x of d.byAccount) expect(sum(db, { ...base, counts: "spent", accountId: x.accountId })).toBe(x.cents);
      expect(d.months.at(-1)!.spentCents).toBe(spent);
      expect(d.runningTotal[30]!.thisCents).toBe(spent);
    }
    const [all, one, two] = views;
    for (const key of ["spentCents", "inCents", "investedCents"] as const) {
      expect(all.headline[key]).toBe(one.headline[key] + two.headline[key]);
    }
    expect(all.balance.combinedCents).toBe(333);
    expect(all.movedBetweenAccounts).toBeNull();
    expect(two.movedBetweenAccounts).toEqual({ inCents: 10000, outCents: 0 });
    expect(all.missingStatements).toEqual([]);
    expect(dashboard(db, "all", "2026-04-01", "2026-04-30").missingStatements).toHaveLength(2);
  });

  it("reports auto-filed percentage only for imported rows", () => {
    const db = getDb();
    const atm = { bankType: "CASH WITHDRAWAL ATM", rawText: "CASH WITHDRAWAL ATM" };
    arrive(db, [{ date: "2026-05-02", ...atm }, { date: "2026-05-03", ...shop("NEW PLACE") }]);
    const d = dashboard(db, "all", "2026-05-01", "2026-05-31");
    expect(d.months.at(-1)!.autoFiledPercent).toBe(50);
    expect(d.headline.previous).toBeNull();
  });

  it("finds the previous period across year ends and leap years", () => {
    expect(previousPeriod("2027-01-01", "2027-01-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(previousPeriod("2028-03-01", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(previousPeriod("2028-02-01", "2028-02-29")).toEqual({ from: "2028-01-01", to: "2028-01-31" });
    expect(previousPeriod("2027-01-01", "2027-12-31")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(previousPeriod("2027-01-01", "2027-03-31")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(previousPeriod("2028-03-01", "2028-03-10")).toEqual({ from: "2028-02-20", to: "2028-02-29" });
    expect(previousPeriod("2027-01-02", "2027-01-31")).toEqual({ from: "2026-12-03", to: "2027-01-01" });
  });

  it("never adds another currency to SGD", () => {
    const { db } = month();
    db.prepare("UPDATE accounts SET currency = 'USD' WHERE bank = 'DBS'").run();
    const d = dashboard(db, "all", "2026-03-01", "2026-03-31");
    expect(d.headline.spentCents).toBe(2000 + 250);
    expect(d.balance.combinedCents).toBe(111);
  });
});

describe("transactions", () => {
  it("drops links and pairs when a treatment no longer allows them", () => {
    const { db, meal, groceries, back } = month();
    editTransaction(db, meal, { treatment: "pass_through" });
    expect(row(db, back).paybacks.map((l) => l.expenseTxId)).toEqual([groceries]);
    editTransaction(db, back, { categoryId: cat(db, "Family"), treatment: "normal" });
    expect(row(db, groceries).paybacks).toEqual([]);
  });

  it("refuses links beyond the payback or the expense, changing nothing", () => {
    const { db, meal, back } = month();
    expect(() => editTransaction(db, back, { paybackLinks: [{ expenseTxId: meal, amountCents: 1301 }] })).toThrow(/more than/);
    expect(row(db, back).paybacks).toHaveLength(2);
  });

  it("keeps paybacks within one currency", () => {
    const { db, a, back } = month();
    const usd = findOrCreateAccount(db, { bank: "DBS", name: "Made-up USD", accountNumber: "000-000-0099", currency: "USD" });
    const add = (accountId: number) => addTransaction(db, {
      accountId, date: "2026-04-01", direction: "out", amountCents: 700, merchantName: "Bookshop",
      categoryId: cat(db, "Shopping"), treatment: "normal",
    }).id;
    const [abroad, home] = [add(usd), add(a)];
    expect(() => editTransaction(db, back, { paybackLinks: [{ expenseTxId: abroad, amountCents: 100 }] })).toThrow(/same currency/);
    expect(row(db, back).paybacks).toHaveLength(2);
    const offered = candidates(db, back, "bookshop").rows.map((c) => c.tx.id);
    expect(offered).toEqual([home]);
    editTransaction(db, back, { paybackLinks: [{ expenseTxId: home, amountCents: 100 }] });
    editTransaction(db, home, { accountId: usd });
    expect(row(db, back).paybacks).toEqual([]);
  });

  it("adds by hand, edits and removes; imported rows keep their statement values", () => {
    const { db, a, meal, food } = month();
    const added = addTransaction(db, {
      accountId: a, date: "2026-03-30", direction: "out", amountCents: 500, merchantName: "Hawker",
      categoryId: food, treatment: "normal",
    });
    expect(added).toMatchObject({ countedCents: 500, status: "filed", paymentType: "Manual", importId: null });
    expect(editTransaction(db, added.id, { amountCents: 600 }).tx.amountCents).toBe(600);
    expect(() => editTransaction(db, meal, { amountCents: 1 })).toThrow(/statement/);
    expect(() => editTransaction(db, meal, { categoryId: cat(db, "Salary") })).toThrow(/spending category/);
  });

  it("filters, sorts, pages and totals", () => {
    const { db, a } = month();
    const page = listTransactions(db, { q: "noodle" });
    expect(page).toMatchObject({ total: 1, countedCents: 2000, outCents: 2000, inCents: 0 });
    expect(listTransactions(db, { sort: "amount" }, 2, 0).rows.map((r) => r.amountCents)).toEqual([500000, 40000]);
    expect(listTransactions(db, { accountId: a, minCents: 3000, maxCents: 3000 }).total).toBe(1);
    expect(listTransactions(db, { tagId: 1 }).total).toBe(1);
    expect(listTransactions(db, { q: "7.77" }).total).toBe(1);
  });

  it("escapes formulas and quotes in the CSV", () => {
    expect(csvText("=1+1")).toBe("'=1+1");
    expect(csvText("+65")).toBe("'+65");
    expect(csvText("-x")).toBe("'-x");
    expect(csvText("@a")).toBe("'@a");
    expect(csvText('say "hi", ok')).toBe('"say ""hi"", ok"');
    const { db, meal } = month();
    editTransaction(db, meal, { note: "=HYPERLINK(1)" });
    const csv = exportCsv(db, {});
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain("-9.00,"); // a number, not escaped
  });
});
