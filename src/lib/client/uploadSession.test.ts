import { describe, expect, it } from "vitest";
import type { ImportPreview, ImportRecord, ImportSummary, ParsedStatement } from "@/shared/types";
import * as u from "./uploadSession";
import { tx } from "./testing";

const record = (id: number, patch: Partial<ImportRecord> = {}): ImportRecord => ({
  id, type: "ocbc", fileName: `made-up-${id}.pdf`, status: "draft", accountIds: [], periodStart: "2026-10-01",
  periodEnd: "2026-10-31", createdAt: "2026-11-01T00:00:00Z", savedAt: null, overridden: false,
  counts: { rows: 4, autoFiled: 1, unreviewed: 3 }, ...patch,
});
const statement: ParsedStatement = {
  type: "ocbc", warnings: [],
  accounts: [{
    bank: "OCBC", accountNumber: "1234", accountName: "Test", currency: "SGD", periodStart: "2026-10-01",
    periodEnd: "2026-10-31", openingCents: 1000, closingCents: 700, printedWithdrawalsCents: null,
    printedDepositsCents: null,
    rows: [1, 2, 3].map((seq) => ({
      seq, page: 1, date: "2026-10-02", valueDate: null, purchaseDate: null, bankType: "X", knownType: true,
      rawText: "X", direction: "out" as const, amountCents: 100, balanceCents: 1000 - seq * 100,
      originalCurrency: null, originalAmount: null, feeForSeq: null,
    })),
  }],
};
const preview = (id: number, ok = true): ImportPreview => ({
  import: record(id), statement, checksOk: ok, duplicates: [], brokerDuplicates: [], toReview: 3,
  checks: [{ id: "bal", label: "Balance", ok, expected: "1.00", actual: "2.00", accountIndex: 0, rowSeq: 2, message: "Row 2." }],
});
const run = (...actions: u.UploadAction[]) => actions.reduce(u.uploadReducer, u.initialUpload);

const uploaded = () => run(
  { type: "added", names: ["a.pdf", "b.pdf", "c.pdf"] },
  { type: "results", ids: ["f1", "f2", "f3"], results: [
    { fileName: "a.pdf", ok: true, importId: 1, type: "ocbc" },
    { fileName: "b.pdf", ok: false, code: "picture_pdf", message: "This is a picture." },
    { fileName: "c.pdf", ok: true, importId: 2, type: "dbs" },
  ] },
);

describe("upload session", () => {
  it("keeps a result per file and saves only when every draft passes or has a reason", () => {
    expect(u.uploadStep(u.initialUpload)).toBe("drop");
    let s = uploaded();
    expect(s.files.map((f) => f.status)).toEqual(["checking", "rejected", "checking"]);
    s = [{ type: "preview", id: "f1", preview: preview(1) }, { type: "preview", id: "f3", preview: preview(2, false) }]
      .reduce((x, a) => u.uploadReducer(x, a as u.UploadAction), s);
    expect([u.draftsToCount(s), u.draftsToCount(uploaded())]).toEqual([[1, 2], null]);
    expect([u.canSaveAll(s), u.failedChecks(s.files[2]!).length]).toEqual([false, 1]);
    s = u.uploadReducer(s, { type: "override", id: "f3", reason: "  " });
    expect(u.canSaveAll(s)).toBe(false);
    s = u.uploadReducer(s, { type: "override", id: "f3", reason: "Checked by hand" });
    expect(u.canSaveAll(s)).toBe(true);
    s = u.uploadReducer(s, { type: "preview", id: "f3", preview: preview(2) });
    expect(s.files[2]!.overrideReason).toBeNull();
    s = u.uploadReducer(u.uploadReducer(s, { type: "saved", id: "f1", unreviewed: 0 }), { type: "saved", id: "f3", unreviewed: 0 });
    expect([u.uploadStep(s), u.savedImportIds(s), u.bringsCards(s)]).toEqual(["saved", [1, 2], false]);
    expect(u.bringsCards(u.uploadReducer(s, { type: "saved", id: "f3", unreviewed: 2 }))).toBe(true);
  });

  it("lists the same draft once", () => {
    const s = run({ type: "added", names: ["a.pdf", "a.pdf"] }, { type: "results", ids: ["f1", "f2"], results: [
      { fileName: "a.pdf", ok: true, importId: 1, type: "ocbc" }, { fileName: "a.pdf", ok: true, importId: 1, type: "ocbc" },
    ] });
    expect(s.files).toHaveLength(1);
  });

  it("offers a draft left unsaved, to resume or discard", () => {
    let s = run({ type: "leftovers", imports: [record(5), record(6, { status: "saved" }), record(7)] });
    expect(s.leftovers.map((l) => l.id)).toEqual([5, 7]);
    s = u.uploadReducer(s, { type: "resume", importIds: [5] });
    expect(s.files).toMatchObject([{ importId: 5, status: "checking", fileName: "made-up-5.pdf" }]);
    s = u.uploadReducer(s, { type: "discarded", importId: 7 });
    expect(s.leftovers).toEqual([]);
  });

  it("corrects a row without touching the original", () => {
    const fixed = u.correctRow(statement, 0, 2, { amountCents: 150 });
    const rows = (s: ParsedStatement) => (s.type === "tiger" ? [] : s.accounts[0]!.rows);
    expect(rows(fixed).map((x) => x.amountCents)).toEqual([100, 150, 100]);
    expect(rows(statement)[1]!.amountCents).toBe(100);
    expect(rows(u.correctRow(statement, 0, 2, null))).toHaveLength(2);
    expect(u.rowsAround(statement, preview(1, false).checks[0]!, 1).map((x) => x.seq)).toEqual([1, 2, 3]);
    expect(u.describeStatement(statement)).toEqual({ last4: ["1234"], from: "2026-10-01", to: "2026-10-31", count: 3 });
  });

  it("joins the summaries of one upload", () => {
    const pair = { outTx: tx(1), inTx: tx(2), daysApart: 0 };
    const summary = (id: number, auto: number): ImportSummary => ({
      import: record(id), autoFiled: [tx(auto, { date: `2026-10-0${auto}` })], skipped: [], filedByUser: 2,
      unreviewed: 0, ownTransfers: [pair], transferSuggestions: [], brokerAdded: null,
    });
    const all = u.combineSummaries([summary(1, 3), summary(2, 4)]);
    expect(all).toMatchObject({ rows: 8, autoCount: 2, autoPercent: 25, filedByUser: 4 });
    expect(all.autoFiled.map((t) => t.id)).toEqual([4, 3]);
    expect(all.ownTransfers).toHaveLength(1);
  });

});

describe("brokerAdded", () => {
  const added = (trades: number, deposits: number) => ({ brokerAdded: { trades, deposits, rebates: 0, fx: 0, dividends: 0 } });

  it("adds up the rows over all Tiger imports", () => {
    expect(u.brokerAdded([added(2, 1), { brokerAdded: null }, added(0, 1)])).toEqual(["2 trades", "2 deposits and withdrawals"]);
  });
  it("is empty when nothing was new, and null without a count", () => {
    expect(u.brokerAdded([added(0, 0)])).toEqual([]);
    expect(u.brokerAdded([{ brokerAdded: null }])).toBeNull();
  });
});
