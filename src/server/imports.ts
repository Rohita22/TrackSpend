/** Upload, preview, save, summary and undo of statement imports. */
import { createHash } from "node:crypto";
import { createBackup } from "@/db/backup";
import { getDb, type Database } from "@/db";
import { hashAccountNumber } from "@/db/repo/accounts";
import {
  addStatementPeriod, createDraft, findImportByHash, getImport, listImports, markSaved, recordImportMatches,
  updateDraftStatement, type StoredImport,
} from "@/db/repo/imports";
import { findBrokerDuplicates, insertTigerStatement } from "@/db/repo/investments";
import { existingRows, getTransactions, insertTransaction, listUnreviewed, updateTransaction } from "@/db/repo/transactions";
import { undoImport, undoImpact } from "@/db/repo/undoImport";
import { clearUndo } from "@/db/repo/undoLog";
import { RepoError } from "@/db/repo/util";
import { checkStatement, findDuplicates, parseStatement, StatementError } from "@/parsers";
import { readableDate } from "@/parsers/check";
import type {
  ImportPreview, ImportRecord, ImportSummary, InvestmentTable, ParsedBankAccount, ParsedBankStatement, ParsedStatement, Transaction, UploadResult,
} from "@/shared/types";
import { monthEnd, monthOf, monthStart } from "./dates";
import { matchDeposits } from "./deposits";
import { fileNewTransactions, partnersOf, sendToReview } from "./filing";
import { HttpError } from "./http";
import { withCounted } from "./money";
import { countCards, resetReviewSession } from "./review";
import type { CorrectedStatement } from "./statementSchema";
import { autoPairs, markTransfers, ownTransfers, suggestions } from "./transfers";

export const MAX_FILES = 20;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/* ----------------------------------------------------------- what is stored */

/** A stored bank account keeps a hash in place of the number; `accountNumber` is only the last 4 digits. */
type StoredAccount = ParsedBankAccount & { numberHash: string };
type StoredBank = Omit<ParsedBankStatement, "accounts"> & { accounts: StoredAccount[] };

const last4 = (number: string) => number.replace(/\D/g, "").slice(-4);

/** Takes the statement's own account numbers out of everything that is kept or sent. */
export function mask(statement: ParsedStatement): ParsedStatement {
  const numbers = statement.type === "tiger" ? [statement.accountNumber] : statement.accounts.map((a) => a.accountNumber);
  const patterns = numbers.map((n) => n.replace(/\D/g, "")).filter((n) => n.length > 4)
    .map((n) => [new RegExp([...n].join("[- ]?"), "g"), `...${n.slice(-4)}`] as const);
  const scrub = <T extends string | null>(text: T): T =>
    (text === null ? text : patterns.reduce<string>((t, [find, put]) => t.replace(find, put), text)) as T;
  const warnings = statement.warnings.map((w) => ({ ...w, message: scrub(w.message), text: scrub(w.text) }));
  if (statement.type === "tiger") {
    return {
      ...statement, warnings, accountNumber: last4(statement.accountNumber),
      unknownSections: statement.unknownSections.map((s) => ({ ...s, text: scrub(s.text) })),
    };
  }
  const accounts: StoredAccount[] = statement.accounts.map((a) => ({
    ...a, accountNumber: last4(a.accountNumber), numberHash: hashAccountNumber(a.bank, a.accountNumber),
    accountName: scrub(a.accountName),
  }));
  return { ...statement, warnings, accounts };
}

function visible(statement: ParsedStatement): ParsedStatement {
  if (statement.type === "tiger") return statement;
  return { ...statement, accounts: (statement as StoredBank).accounts.map(({ numberHash: _, ...a }) => a) };
}

const current = (stored: StoredImport) => stored.edited ?? stored.parsed;

function knownAccount(db: Database, account: StoredAccount): number | undefined {
  return db.prepare("SELECT id FROM accounts WHERE number_hash = ? AND currency = ?").pluck()
    .get(account.numberHash, account.currency) as number | undefined;
}

/** A draft has no statement periods yet, so its accounts are looked up. */
function withAccounts(db: Database, record: ImportRecord): ImportRecord {
  if (record.status !== "draft" || record.type === "tiger") return record;
  const statement = current(getImport(db, record.id)) as StoredBank;
  return { ...record, accountIds: statement.accounts.flatMap((a) => knownAccount(db, a) ?? []) };
}

export const importList = (db: Database) => listImports(db).map((r) => withAccounts(db, r));

/* ------------------------------------------------------------------- upload */

/** "November 2026" for one whole calendar month, otherwise "15 Nov 2026 to 14 Dec 2026". */
export function periodInWords(from: string, to: string): string {
  const month = monthOf(from);
  if (from === monthStart(month) && to === monthEnd(month)) {
    return new Date(`${from}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  }
  return `${readableDate(from)} to ${readableDate(to)}`;
}

function already(db: Database, hash: string, fileName: string): UploadResult | null {
  const id = findImportByHash(db, hash);
  if (id === null) return null;
  const { record } = getImport(db, id);
  if (record.status === "draft") return { fileName, ok: true, importId: id, type: record.type };
  return {
    fileName, ok: false, code: "duplicate_file",
    message: `You already uploaded this statement (${periodInWords(record.periodStart, record.periodEnd)}). Nothing was added.`,
  };
}

async function uploadOne(file: File): Promise<UploadResult> {
  const fileName = (file.name || "statement.pdf").slice(-200);
  try {
    if (file.size > MAX_FILE_BYTES) {
      return { fileName, ok: false, code: "parse_error", message: "This file is over 20 MB, which is too large for a statement." };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const hash = createHash("sha256").update(bytes).digest("hex");
    const before = already(getDb(), hash, fileName);
    if (before) return before;
    const statement = mask(await parseStatement(bytes));
    // Another request may have stored it while this one was being read.
    const db = getDb();
    return already(db, hash, fileName) ?? {
      fileName, ok: true, type: statement.type,
      importId: createDraft(db, { type: statement.type, fileName, fileHash: hash, statement }),
    };
  } catch (error) {
    if (error instanceof StatementError) return { fileName, ok: false, code: error.code, message: error.message };
    console.error(error);
    return { fileName, ok: false, code: "parse_error", message: "This file could not be read. Download it again and retry." };
  }
}

export async function upload(files: File[]): Promise<UploadResult[]> {
  if (files.length === 0) throw new HttpError(400, "Choose at least one PDF to upload.");
  if (files.length > MAX_FILES) throw new HttpError(400, `Upload at most ${MAX_FILES} files at a time.`);
  const out: UploadResult[] = [];
  for (const file of files) out.push(await uploadOne(file));
  return out;
}

/* ------------------------------------------------------------------ preview */

const span = (account: ParsedBankAccount) => {
  const dates = account.rows.map((r) => r.date).sort();
  return [dates[0] ?? account.periodStart, dates.at(-1) ?? account.periodEnd] as const;
};

function bankDuplicates(db: Database, stored: StoredImport): ImportPreview["duplicates"] {
  const statement = current(stored);
  if (statement.type === "tiger") return [];
  const { id, status } = stored.record;
  // Once saved, what was skipped is what was recorded as matched.
  const matched = status === "saved"
    ? new Set(db.prepare("SELECT row_id FROM import_matches WHERE import_id = ? AND table_name = 'transactions'")
      .pluck().all(id) as number[])
    : null;
  return (statement as StoredBank).accounts.flatMap((account, accountIndex) => {
    const accountId = knownAccount(db, account);
    if (accountId === undefined) return [];
    const existing = existingRows(db, accountId, ...span(account)).filter((r) => !matched || matched.has(r.id));
    return findDuplicates(account.rows, existing).map((d) => ({ accountIndex, ...d }));
  });
}

export function preview(db: Database, id: number): ImportPreview {
  const stored = getImport(db, id);
  const statement = current(stored);
  const checks = checkStatement(statement);
  return {
    import: withAccounts(db, stored.record),
    statement: visible(statement),
    checks,
    checksOk: checks.every((c) => c.ok),
    duplicates: bankDuplicates(db, stored),
    brokerDuplicates: statement.type === "tiger" && stored.record.status === "draft"
      ? findBrokerDuplicates(db, statement)
      : [],
    toReview: stored.record.status === "draft" ? cardsAfterSaving(db, [{ id, statement }]) : null,
  };
}

/**
 * The count for several uploads saved together, so that a shop or transfer they share is counted once. Uploads
 * already saved add nothing; null when none is left to save.
 */
export function toReviewTogether(db: Database, ids: number[]): { toReview: number | null } {
  const drafts = [...new Set(ids)].map((id) => ({ id, stored: getImport(db, id) }))
    .filter(({ stored }) => stored.record.status === "draft")
    .map(({ id, stored }) => ({ id, statement: current(stored) }));
  return { toReview: drafts.length ? cardsAfterSaving(db, drafts) : null };
}

/**
 * Takes the corrected rows and figures. Which bank and account it is, and the parser's warnings, stay as they
 * were read.
 */
export function editStatement(db: Database, id: number, input: CorrectedStatement): ImportPreview {
  const { parsed, record } = getImport(db, id);
  if (record.status !== "draft") throw new RepoError("This import is already saved.", "conflict");
  if (input.type !== parsed.type) throw new RepoError("That is a different kind of statement.");
  let next: ParsedStatement;
  if (input.type === "tiger" && parsed.type === "tiger") {
    next = { ...parsed, ...input };
  } else {
    const original = parsed as StoredBank;
    const edited = input as Exclude<CorrectedStatement, { type: "tiger" }>;
    if (edited.accounts.length !== original.accounts.length) {
      throw new RepoError("The corrected statement has a different number of accounts.");
    }
    next = {
      ...original,
      accounts: original.accounts.map((account, i) => {
        const change = edited.accounts[i]!;
        const rows = change.rows.map((r) => ({ ...r, rawText: r.rawText.trim() ? r.rawText : r.bankType || "Unknown" }));
        return { ...account, ...change, rows };
      }),
    };
  }
  updateDraftStatement(db, id, next);
  return preview(db, id);
}

/* --------------------------------------------------------------------- save */

function accountFor(db: Database, a: StoredAccount): number {
  return knownAccount(db, a) ?? Number(
    db.prepare("INSERT INTO accounts (bank, name, number_hash, last4, currency) VALUES (?,?,?,?,?)")
      .run(a.bank, a.accountName, a.numberHash, a.accountNumber, a.currency).lastInsertRowid,
  );
}

/** Returns the ids of the rows added. */
function saveBank(db: Database, importId: number, statement: StoredBank): number[] {
  return statement.accounts.flatMap((account) => {
    const accountId = accountFor(db, account);
    // Before inserting, so that repeats inside this statement are all kept.
    const duplicates = findDuplicates(account.rows, existingRows(db, accountId, ...span(account)));
    addStatementPeriod(db, {
      importId, accountId, periodStart: account.periodStart, periodEnd: account.periodEnd,
      openingCents: account.openingCents, closingCents: account.closingCents,
    });
    recordImportMatches(db, importId, duplicates.map((d) => d.existingTxId));

    const bySeq = new Map(duplicates.map((d) => [d.rowSeq, d.existingTxId]));
    const added: { id: number; feeForSeq: number | null }[] = [];
    for (const row of account.rows) {
      if (bySeq.has(row.seq)) continue;
      const id = insertTransaction(db, { ...row, accountId, importId, feeForTxId: null });
      bySeq.set(row.seq, id);
      added.push({ id, feeForSeq: row.feeForSeq });
    }
    for (const { id, feeForSeq } of added) {
      const purchase = feeForSeq === null ? undefined : bySeq.get(feeForSeq);
      if (purchase !== undefined && purchase !== id) updateTransaction(db, id, { feeForTxId: purchase });
    }
    return added.map((r) => r.id);
  });
}

export function save(db: Database, id: number, input: { override?: boolean; reason?: string }) {
  const stored = getImport(db, id);
  if (stored.record.status !== "draft") throw new RepoError("This import is already saved.", "conflict");
  const statement = current(stored);
  const failed = checkStatement(statement).filter((c) => !c.ok);
  const reason = input.reason?.trim();
  if (failed.length && !(input.override && reason)) {
    throw new HttpError(409,
      `The balance check failed. ${failed[0]!.message} Correct it, or save anyway and say why.`,
      "checks_failed", failed);
  }
  // Outside the transaction: a backup cannot be taken inside one.
  createBackup("before_import", db);
  db.transaction(() => {
    write(db, id, statement, { overridden: failed.length > 0, reason: failed.length ? reason : null });
    clearUndo(db); // a new upload starts afresh: undo never reaches back past it
  }).immediate();
  return summary(db, id);
}

/** Everything saving does to the database. Run inside a transaction. */
function write(
  db: Database, id: number, statement: ParsedStatement, override: { overridden: boolean; reason?: string | null },
): void {
  // First, so a second save of the same draft stops before adding anything.
  markSaved(db, id, override);
  if (statement.type === "tiger") insertTigerStatement(db, id, statement);
  else {
    fileNewTransactions(db, saveBank(db, id, statement as StoredBank));
    markTransfers(db);
  }
  matchDeposits(db);
}

const waiting = (db: Database) =>
  db.prepare("SELECT id FROM transactions WHERE status = 'unreviewed'").pluck().all() as number[];

const ROLL_BACK = Symbol("roll back");

/** How many cards saving these drafts would leave: the real saves, then rolled back, so nothing is kept. */
function cardsAfterSaving(db: Database, drafts: { id: number; statement: ParsedStatement }[]): number | null {
  let cards: number | null = null;
  try {
    db.transaction(() => {
      const before = new Set(waiting(db));
      for (const { id, statement } of drafts) write(db, id, statement, { overridden: false });
      cards = countCards(db, listUnreviewed(db).map((tx) => tx.id).filter((tx) => !before.has(tx)));
      throw ROLL_BACK;
    }).immediate();
  } catch (error) {
    // A preview must still open, so that the rows can be corrected.
    if (error !== ROLL_BACK) console.error(error);
  }
  return cards;
}

const BROKER_TABLES: Record<InvestmentTable, string> = {
  trades: "trades", deposits: "inv_deposits", rebates: "inv_rebates", fx: "inv_fx", dividends: "inv_dividends",
};

/** The rows this import owns: those an earlier statement already had are not among them. */
function brokerAdded(db: Database, id: number): Record<InvestmentTable, number> {
  return Object.fromEntries(Object.entries(BROKER_TABLES).map(([name, table]) =>
    [name, db.prepare(`SELECT COUNT(*) FROM ${table} WHERE import_id = ?`).pluck().get(id) as number],
  )) as Record<InvestmentTable, number>;
}

export function summary(db: Database, id: number): ImportSummary {
  const { record } = getImport(db, id);
  if (record.status !== "saved") throw new RepoError("This import has not been saved yet.", "conflict");
  const rows = (where: string) => {
    const ids = db.prepare(`SELECT id FROM transactions WHERE import_id = ? AND ${where} ORDER BY date, seq, id`)
      .pluck().all(id) as number[];
    return withCounted(db, getTransactions(db, ids));
  };
  const inImport = (s: { outTx: Transaction; inTx: Transaction }) => s.outTx.importId === id || s.inTx.importId === id;
  const count = (where: string) =>
    db.prepare(`SELECT COUNT(*) FROM transactions WHERE import_id = ? AND ${where}`).pluck().get(id) as number;
  return {
    import: record,
    autoFiled: rows("filed_by = 'auto' AND treatment <> 'own_transfer'"),
    ownTransfers: ownTransfers(db).filter(inImport),
    skipped: rows("skipped_at IS NOT NULL AND status = 'filed'"),
    filedByUser: count("filed_by = 'user' AND skipped_at IS NULL"),
    unreviewed: count("status = 'unreviewed'"),
    transferSuggestions: suggestions(db).filter(inImport),
    brokerAdded: record.type === "tiger" ? brokerAdded(db, id) : null,
  };
}

/* --------------------------------------------------------------------- undo */

function savedOnly(db: Database, id: number): void {
  if (getImport(db, id).record.status !== "saved") {
    throw new RepoError("This upload was never saved, so discard it instead.", "conflict");
  }
}

export function impact(db: Database, id: number) {
  savedOnly(db, id);
  const result = undoImpact(db, id);
  // Pairs the app marked itself are not the user's work.
  const automatic = new Set(autoPairs(db).flatMap((p) => [p.outTxId, p.inTxId]));
  return {
    ...result,
    manualWork: result.manualWork.filter((w) => w.what !== "confirmed transfer" || !automatic.has(w.txId!)),
  };
}

export function undo(db: Database, id: number): { backup: string } {
  savedOnly(db, id);
  // The rows that will really go: those no other import also covers.
  const going = db.prepare(`SELECT id FROM transactions t WHERE import_id = @id AND NOT EXISTS
      (SELECT 1 FROM import_matches x WHERE x.table_name = 'transactions' AND x.row_id = t.id AND x.import_id <> @id)`)
    .pluck().all({ id }) as number[];
  const partners = partnersOf(db, going);
  const result = undoImport(db, id); // backs up first
  db.transaction(() => {
    sendToReview(db, partners);
    matchDeposits(db);
    resetReviewSession(db);
  })();
  return result;
}
