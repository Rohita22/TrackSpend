import { describe, expect, it } from "vitest";
import type { ParsedTigerStatement } from "@/shared/types";
import { getDb } from "./connection";
import { recordImportMatches } from "./repo/imports";
import { findBrokerDuplicates, insertTigerStatement, listInvestments, updateInvestment } from "./repo/investments";
import { getTransaction, updateTransaction } from "./repo/transactions";
import { undoImpact, undoImport } from "./repo/undoImport";
import { category, merchant, savedImport, tx, useTempDirs } from "./testing";

useTempDirs();

const trade = (seq: number, shares = "1.50") => ({
  seq, tradedAt: "2026-01-05T15:00:00Z", usDate: "2026-01-05", settleDate: null, ticker: "ABC", name: "Made up",
  side: "buy", shares, price: "10", currency: "USD", amountCents: 1500, commissionCents: 99, platformFeeCents: 100,
  settlementFeeCents: 1, otherFeeCents: 0, gstCents: 18,
});

const tiger = (trades: object[], extra: object = {}) =>
  ({ type: "tiger", trades, cashMoves: [], rebates: [], fx: [], dividends: [], ...extra }) as unknown as
    ParsedTigerStatement;

const everything = {
  cashMoves: [{ seq: 1, date: "2026-01-05", kind: "withdrawal", currency: "SGD", amountCents: 500 }],
  rebates: [{ seq: 1, date: "2026-01-05", type: "Order Rebate", currency: "USD", amountCents: 7 }],
  fx: [{
    seq: 1, tradedAt: "2026-01-05T14:00:00Z", usDate: "2026-01-05", sgdOutCents: 1300, usdInCents: 1000,
    usdQuantity: "10", rate: "1.3",
  }],
  dividends: [{ seq: 1, date: "2026-01-05", ticker: "ABC", currency: "USD", grossCents: 10, taxCents: 3, netCents: 7 }],
};

describe("overlapping broker statements", () => {
  it("skips recorded rows, keeps repeats, and still recognises an edited row", () => {
    const db = getDb();
    const a = savedImport(db, "a");
    expect(insertTigerStatement(db, a, tiger([trade(1), trade(2)], everything))).toEqual([]);
    expect(listInvestments(db, "trades")).toHaveLength(2);
    const [first] = listInvestments(db, "trades");
    updateInvestment(db, "trades", first!.id, { shares: "9", amountCents: 1 });

    const second = tiger([trade(1, "1.5"), trade(2), trade(3)], everything);
    const duplicates = findBrokerDuplicates(db, second);
    expect(duplicates.map((d) => [d.table, d.seq])).toEqual(
      [["trades", 1], ["trades", 2], ["deposits", 1], ["rebates", 1], ["fx", 1], ["dividends", 1]]);
    expect(insertTigerStatement(db, savedImport(db, "b"), second)).toEqual(duplicates);
    expect(listInvestments(db, "trades")).toHaveLength(3);
    for (const table of ["deposits", "rebates", "fx", "dividends"] as const) {
      expect(listInvestments(db, table), table).toHaveLength(1);
    }
  });

  it("hands shared investment rows to the remaining import", () => {
    const db = getDb();
    const a = savedImport(db, "a");
    insertTigerStatement(db, a, tiger([trade(1), trade(2, "2")], everything));
    const b = savedImport(db, "b");
    insertTigerStatement(db, b, tiger([trade(1)], everything));
    for (const row of listInvestments(db, "trades")) updateInvestment(db, "trades", row.id, { ticker: "XYZ" });

    const impact = undoImpact(db, a);
    expect(impact).toMatchObject({ transactions: 0, investmentRows: 1 });
    expect(impact.manualWork).toHaveLength(1);
    undoImport(db, a);
    expect(listInvestments(db, "trades").map((r) => r.importId)).toEqual([b]);
    expect(listInvestments(db, "fx")).toHaveLength(1);
    expect(undoImpact(db, b).investmentRows).toBe(5);
    undoImport(db, b);
    for (const table of ["trades", "deposits", "rebates", "fx", "dividends"] as const) {
      expect(listInvestments(db, table), table).toEqual([]);
    }
  });
});

describe("overlapping bank statements", () => {
  it("keeps shared rows and their manual work until the last import is undone", () => {
    const db = getDb();
    const food = category(db, "Food & Drinks");
    const a = savedImport(db, "a");
    const onlyA = tx(db, { importId: a });
    const both = tx(db, { importId: a, merchantId: merchant(db, "Sample Cafe") });
    updateTransaction(db, both, { status: "filed", filedBy: "user", categoryId: food, note: "keep me" });
    const b = savedImport(db, "b");
    const c = savedImport(db, "c");
    recordImportMatches(db, b, [both]);
    recordImportMatches(db, c, [both]);

    expect(undoImpact(db, a)).toMatchObject({ transactions: 1, manualWork: [] });
    undoImport(db, a);
    expect(getTransaction(db, both)).toMatchObject({ importId: b, note: "keep me", categoryId: food });
    expect(() => getTransaction(db, onlyA)).toThrow(/No such/);
    // b owns it now, c still covers it
    expect(undoImpact(db, b)).toMatchObject({ transactions: 0, manualWork: [] });
    undoImport(db, b);
    expect(getTransaction(db, both).importId).toBe(c);
    expect(undoImpact(db, c).transactions).toBe(1);
    expect(undoImpact(db, c).manualWork.map((w) => w.what)).toEqual(["your filing", "note"]);
    undoImport(db, c);
    expect(() => getTransaction(db, both)).toThrow(/No such/);
    expect(db.prepare("SELECT COUNT(*) FROM import_matches").pluck().get()).toBe(0);
  });
});
