import type { ImportRecord, ParsedStatement, StatementType } from "@/shared/types";
import type { Database } from "../connection";
import { now, RepoError } from "./util";

export interface StatementPeriod {
  importId: number;
  accountId: number;
  periodStart: string;
  periodEnd: string;
  openingCents: number;
  closingCents: number;
}

export interface StoredImport {
  record: ImportRecord;
  fileHash: string;
  /** As parsed. */
  parsed: ParsedStatement;
  /** After the user's corrections, else null. */
  edited: ParsedStatement | null;
  overrideReason: string | null;
}

function periodOf(statement: ParsedStatement): { start: string; end: string } {
  if (statement.type === "tiger") return { start: statement.periodStart, end: statement.periodEnd };
  const starts = statement.accounts.map((a) => a.periodStart).sort();
  const ends = statement.accounts.map((a) => a.periodEnd).sort();
  return { start: starts[0]!, end: ends[ends.length - 1]! };
}

export function findImportByHash(db: Database, fileHash: string): number | null {
  return (db.prepare("SELECT id FROM imports WHERE file_hash = ?").pluck().get(fileHash) as number | undefined) ?? null;
}

export function createDraft(
  db: Database,
  input: { type: StatementType; fileName: string; fileHash: string; statement: ParsedStatement },
): number {
  return db.transaction(() => {
    if (findImportByHash(db, input.fileHash) !== null) {
      throw new RepoError("This file has already been uploaded.", "conflict");
    }
    const period = periodOf(input.statement);
    return Number(
      db.prepare(`INSERT INTO imports (type, file_name, file_hash, period_start, period_end, parsed_json, created_at)
                  VALUES (?,?,?,?,?,?,?)`)
        .run(input.type, input.fileName, input.fileHash, period.start, period.end,
          JSON.stringify(input.statement), now()).lastInsertRowid,
    );
  })();
}

interface Row {
  id: number; type: StatementType; file_name: string; file_hash: string; status: "draft" | "saved";
  period_start: string; period_end: string; overridden: number; override_reason: string | null;
  created_at: string; saved_at: string | null; account_ids: string | null;
  rows: number; auto_filed: number; unreviewed: number;
}

const SELECT = `
  SELECT i.id, i.type, i.file_name, i.file_hash, i.status, i.period_start, i.period_end, i.overridden,
         i.override_reason, i.created_at, i.saved_at,
         (SELECT group_concat(account_id) FROM statement_periods WHERE import_id = i.id) AS account_ids,
         COUNT(t.id) AS rows,
         COALESCE(SUM(t.auto_filed_at_import), 0) AS auto_filed,
         COALESCE(SUM(t.status = 'unreviewed'), 0) AS unreviewed
  FROM imports i LEFT JOIN transactions t ON t.import_id = i.id`;

function toRecord(r: Row): ImportRecord {
  return {
    id: r.id, type: r.type, fileName: r.file_name, status: r.status,
    accountIds: r.account_ids ? r.account_ids.split(",").map(Number) : [],
    periodStart: r.period_start, periodEnd: r.period_end, createdAt: r.created_at, savedAt: r.saved_at,
    overridden: r.overridden === 1,
    counts: { rows: r.rows, autoFiled: r.auto_filed, unreviewed: r.unreviewed },
  };
}

export function listImports(db: Database): ImportRecord[] {
  return (db.prepare(`${SELECT} GROUP BY i.id ORDER BY i.created_at DESC, i.id DESC`).all() as Row[]).map(toRecord);
}

export function getImport(db: Database, id: number): StoredImport {
  const row = db.prepare(`${SELECT} WHERE i.id = ? GROUP BY i.id`).get(id) as Row | undefined;
  if (!row) throw new RepoError("No such import.", "not_found");
  const json = db.prepare("SELECT parsed_json, edited_json FROM imports WHERE id = ?").get(id) as {
    parsed_json: string; edited_json: string | null;
  };
  return {
    record: toRecord(row),
    fileHash: row.file_hash,
    parsed: JSON.parse(json.parsed_json) as ParsedStatement,
    edited: json.edited_json ? (JSON.parse(json.edited_json) as ParsedStatement) : null,
    overrideReason: row.override_reason,
  };
}

function draftOnly(db: Database, id: number): void {
  const status = db.prepare("SELECT status FROM imports WHERE id = ?").pluck().get(id);
  if (status === undefined) throw new RepoError("No such import.", "not_found");
  if (status !== "draft") throw new RepoError("This import is already saved.", "conflict");
}

export function updateDraftStatement(db: Database, id: number, statement: ParsedStatement): void {
  db.transaction(() => {
    draftOnly(db, id);
    const period = periodOf(statement);
    db.prepare("UPDATE imports SET edited_json = ?, period_start = ?, period_end = ? WHERE id = ?")
      .run(JSON.stringify(statement), period.start, period.end, id);
  })();
}

export function deleteDraft(db: Database, id: number): void {
  db.transaction(() => {
    draftOnly(db, id);
    db.prepare("DELETE FROM imports WHERE id = ?").run(id);
  })();
}

export function markSaved(db: Database, id: number, override: { overridden: boolean; reason?: string | null }): void {
  db.transaction(() => {
    draftOnly(db, id);
    db.prepare("UPDATE imports SET status = 'saved', saved_at = ?, overridden = ?, override_reason = ? WHERE id = ?")
      .run(now(), Number(override.overridden), override.reason ?? null, id);
  })();
}

export function addStatementPeriod(db: Database, p: StatementPeriod): void {
  db.prepare(`INSERT INTO statement_periods
      (import_id, account_id, period_start, period_end, opening_cents, closing_cents) VALUES (?,?,?,?,?,?)`)
    .run(p.importId, p.accountId, p.periodStart, p.periodEnd, p.openingCents, p.closingCents);
}

/** Periods of all saved statements, for balances and missing months. */
export function listStatementPeriods(db: Database, accountId?: number): StatementPeriod[] {
  return db.prepare(`SELECT import_id AS importId, account_id AS accountId, period_start AS periodStart,
      period_end AS periodEnd, opening_cents AS openingCents, closing_cents AS closingCents
      FROM statement_periods WHERE @accountId IS NULL OR account_id = @accountId ORDER BY account_id, period_end`)
    .all({ accountId: accountId ?? null }) as StatementPeriod[];
}

/**
 * Call when saving a bank statement, with the existing transaction of every duplicate that was skipped. If the
 * import that owns such a row is undone, the row passes to this one instead of being deleted.
 */
export function recordImportMatches(db: Database, importId: number, existingTxIds: number[]): void {
  db.transaction(() => {
    const insert = db.prepare(`INSERT OR IGNORE INTO import_matches (import_id, table_name, row_id)
        SELECT ?, 'transactions', id FROM transactions WHERE id = ?`);
    for (const txId of existingTxIds) insert.run(importId, txId);
  })();
}
