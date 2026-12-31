import { describe, expect, it } from "vitest";
import { listBackups } from "./backup";
import { getDb } from "./connection";
import { findImportByHash, listImports } from "./repo/imports";
import { insertInvestment, listInvestments, setDepositMatch, updateInvestment } from "./repo/investments";
import { setPaybackLinks } from "./repo/paybacks";
import { setSplits, setTags, updateTransaction, getTransaction } from "./repo/transactions";
import { undoImpact, undoImport } from "./repo/undoImport";
import { findOrCreatePerson } from "./repo/people";
import { confirmTransfer } from "./repo/transfers";
import { account, category, dump, merchant, savedImport, tx, useTempDirs } from "./testing";

useTempDirs();

describe("undo import", () => {
  it("lists manual work, deletes it all, and allows the same file again", () => {
    const db = getDb();
    const food = category(db, "Food & Drinks");
    const m = merchant(db, "Sample Cafe");
    const keptImport = savedImport(db, "keep");
    const elsewhere = tx(db, { importId: keptImport, direction: "in", amountCents: 500 });
    const manual = tx(db);
    const dbsIn = tx(db, {
      importId: keptImport, direction: "in", amountCents: 700, accountId: account(db, "DBS", "999"),
    });
    const before = dump(db);

    const importId = savedImport(db, "undo-me");
    const expense = tx(db, { importId, merchantId: m });
    const transfer = tx(db, { importId, amountCents: 700 });
    updateTransaction(db, expense, {
      status: "filed", filedBy: "user", categoryId: food, note: "lunch", personId: findOrCreatePerson(db, "Sam"),
    });
    setTags(db, expense, ["trip"]);
    setSplits(db, expense, [{ categoryId: food, amountCents: 3000 }]);
    setPaybackLinks(db, elsewhere, [{ expenseTxId: expense, amountCents: 500 }]);
    confirmTransfer(db, transfer, dbsIn);
    const deposit = insertInvestment(db, "deposits", { date: "2026-01-09", amountCents: 700 }, importId);
    updateInvestment(db, "deposits", deposit, { date: "2026-01-10" });
    setDepositMatch(db, deposit, transfer, true);

    const impact = undoImpact(db, importId);
    expect(impact.transactions).toBe(2);
    expect(impact.investmentRows).toBe(1);
    expect(impact.manualWork.map((w) => w.what)).toEqual([
      "your filing", "note", "person: Sam", "tags: trip", "split into 1 parts", "your filing",
      "payback link of 5.00", "confirmed transfer", "edited deposit", "manual deposit match",
    ]);
    expect(impact.manualWork.find((w) => w.what.startsWith("payback"))!.txId).toBe(elsewhere);

    const { backup } = undoImport(db, importId);
    expect(listBackups()[0]!.name).toBe(backup);
    expect(listImports(db).map((i) => i.id)).toEqual([keptImport]);
    expect(getTransaction(db, elsewhere).paybacks).toEqual([]);
    expect(getTransaction(db, manual)).toBeTruthy();
    expect(listInvestments(db, "deposits")).toEqual([]);
    const after = dump(db);
    for (const table of ["splits", "payback_links", "transfer_pairs", "deposit_matches", "filings", "imports"]) {
      expect(after[table], table).toEqual(before[table]);
    }
    expect(findImportByHash(db, "undo-me")).toBeNull();
    expect(() => savedImport(db, "undo-me")).not.toThrow();
  });
});
