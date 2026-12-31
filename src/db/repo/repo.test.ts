import { describe, expect, it } from "vitest";
import type { ParsedTigerStatement } from "@/shared/types";
import { getDb } from "../connection";
import { account, savedImport, tx, useTempDirs } from "../testing";
import { getAccount, listAccounts, renameAccount } from "./accounts";
import { addStatementPeriod, createDraft, deleteDraft, getImport, listImports, listStatementPeriods, updateDraftStatement } from "./imports";
import { insertInvestment, insertTigerStatement, listInvestments, setDepositMatch, updateInvestment } from "./investments";
import { findOrCreatePerson, findOrCreateTag, suggest } from "./people";
import { deleteManualTransaction, existingRows, getTransactions } from "./transactions";

useTempDirs();

describe("accounts and imports", () => {
  it("finds by hash, stores no number, and reports the latest balance", () => {
    const db = getDb();
    const id = account(db);
    expect(account(db)).toBe(id);
    expect(JSON.stringify(db.prepare("SELECT * FROM accounts").all())).not.toContain("000111222");
    expect(getAccount(db, id)).toMatchObject({ last4: "1222", latestBalanceCents: null });
    const importId = savedImport(db, "a");
    addStatementPeriod(db, {
      importId, accountId: id, periodStart: "2026-01-01", periodEnd: "2026-01-31", openingCents: 0, closingCents: 42,
    });
    expect(listAccounts(db)[0]).toMatchObject({ latestBalanceCents: 42, latestBalanceDate: "2026-01-31" });
    expect(listStatementPeriods(db, id)).toHaveLength(1);
    expect(listStatementPeriods(db)).toHaveLength(1);
    expect(renameAccount(db, id, "Daily").name).toBe("Daily");
    tx(db, { importId });
    expect(listImports(db)[0]).toMatchObject({ accountIds: [id], counts: { rows: 1, autoFiled: 0, unreviewed: 1 } });
    expect(existingRows(db, id, "2026-01-01", "2026-01-31")).toHaveLength(1);
  });

  it("edits and discards drafts only, and refuses the same file twice", () => {
    const db = getDb();
    const statement = getImport(db, savedImport(db, "a")).parsed;
    expect(() => createDraft(db, { type: "ocbc", fileName: "x.pdf", fileHash: "a", statement })).toThrow(/already/);
    const draft = createDraft(db, { type: "ocbc", fileName: "x.pdf", fileHash: "b", statement });
    updateDraftStatement(db, draft, statement);
    expect(getImport(db, draft).edited).toEqual(statement);
    deleteDraft(db, draft);
    expect(listImports(db)).toHaveLength(1);
    expect(() => deleteDraft(db, 1)).toThrow(/saved/);
  });
});

describe("investments, suggestions and manual rows", () => {
  it("stores a statement and computes fee totals and matches", () => {
    const db = getDb();
    const importId = savedImport(db, "t");
    insertTigerStatement(db, importId, {
      trades: [{
        seq: 1, tradedAt: "2026-01-05T15:00:00Z", usDate: "2026-01-05", settleDate: null, ticker: "ABC",
        name: "Made up", side: "buy", shares: "1.5", price: "10", currency: "USD", amountCents: 1500,
        commissionCents: 99, platformFeeCents: 100, settlementFeeCents: 1, otherFeeCents: 0, gstCents: 18,
      }],
      cashMoves: [{ seq: 1, date: "2026-01-05", kind: "withdrawal", currency: "SGD", amountCents: 500 }],
      rebates: [], fx: [], dividends: [],
    } as unknown as ParsedTigerStatement);
    expect(listInvestments(db, "trades")[0]).toMatchObject({ totalFeesCents: 218, totalCostCents: 1718, edited: false });
    const [deposit] = listInvestments(db, "deposits");
    expect(deposit).toMatchObject({ amountCents: -500, match: { status: "unmatched", txId: null } });
    const id = tx(db, { direction: "in", amountCents: 500 });
    setDepositMatch(db, deposit!.id, id, false);
    expect(listInvestments(db, "deposits", deposit!.id)[0]!.match).toMatchObject({ status: "matched", txId: id });
    const second = insertInvestment(db, "deposits", { date: "2026-01-06", amountCents: 500 });
    expect(() => setDepositMatch(db, second, id, true)).toThrow(/not possible/);
    deleteManualTransaction(db, id);
    expect(listInvestments(db, "deposits", deposit!.id)[0]!.match.status).toBe("unmatched");
  });

  it("returns, accepts and updates the currency", () => {
    const db = getDb();
    const trade = {
      tradedAt: "2026-01-05T15:00:00Z", usDate: "2026-01-05", ticker: "ABC", side: "buy", shares: "1", price: "10",
      amountCents: 1000,
    };
    const rows = {
      trades: trade,
      deposits: { date: "2026-01-05", amountCents: 500 },
      rebates: { date: "2026-01-05", type: "Order Rebate", amountCents: 7 },
      dividends: { date: "2026-01-05", ticker: "ABC", grossCents: 10, taxCents: 3, netCents: 7 },
    } as const;
    for (const kind of ["trades", "deposits", "rebates", "dividends"] as const) {
      const id = insertInvestment(db, kind, rows[kind]);
      expect(listInvestments(db, kind, id)[0]!.currency, kind).toBe(kind === "deposits" ? "SGD" : "USD");
      const other = insertInvestment(db, kind, { ...rows[kind], currency: "HKD" });
      expect(listInvestments(db, kind, other)[0]!.currency, kind).toBe("HKD");
      updateInvestment(db, kind, other, { currency: "EUR" });
      expect(listInvestments(db, kind, other)[0]!.currency, kind).toBe("EUR");
    }
  });

  it("suggests by prefix first and only deletes manual rows", () => {
    const db = getDb();
    findOrCreatePerson(db, "Aunt Sam");
    findOrCreatePerson(db, "Sam");
    expect(findOrCreatePerson(db, "sam")).toBe(findOrCreatePerson(db, "SAM"));
    expect(suggest(db, "people", "sa").map((p) => p.name)).toEqual(["Sam", "Aunt Sam"]);
    findOrCreateTag(db, "trip");
    expect(suggest(db, "tags", "")).toHaveLength(1);
    const manual = tx(db);
    const imported = tx(db, { importId: savedImport(db, "i") });
    expect(() => deleteManualTransaction(db, imported)).toThrow(/by hand/);
    deleteManualTransaction(db, manual);
    expect(getTransactions(db, [imported, manual])).toHaveLength(1);
  });
});
