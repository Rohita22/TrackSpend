/** The review screen's undo key: snapshots of transactions before a filing. */
import type { Database } from "../connection";
import { now } from "./util";

type Row = Record<string, unknown>;

export interface TxSnapshot {
  tx: Row & { id: number };
  splits: Row[];
  tagIds: number[];
  /** Links where this transaction is the payback. */
  links: Row[];
  filing: Row | null;
  /** How the answer left the row. Without it the row is not checked for later changes. */
  after?: string;
}

const FIELDS = ["merchant_id", "status", "filed_by", "reason", "category_id", "treatment", "person_id", "note",
  "auto_filed_at_import", "skipped_at"];

export function snapshotTransactions(db: Database, ids: number[]): TxSnapshot[] {
  return ids.map((id) => ({
    tx: db.prepare(`SELECT id, ${FIELDS.join(",")} FROM transactions WHERE id = ?`).get(id) as TxSnapshot["tx"],
    splits: db.prepare("SELECT * FROM splits WHERE transaction_id = ?").all(id) as Row[],
    tagIds: db.prepare("SELECT tag_id FROM transaction_tags WHERE transaction_id = ?").pluck().all(id) as number[],
    links: db.prepare("SELECT * FROM payback_links WHERE payback_tx_id = ?").all(id) as Row[],
    filing: (db.prepare("SELECT * FROM filings WHERE transaction_id = ?").get(id) as Row | undefined) ?? null,
  }));
}

/** Everything about a row that an undo could overwrite or lose, as one comparable string. */
function stateOf(db: Database, id: number): string {
  const all = (sql: string) => db.prepare(sql).all({ id });
  return JSON.stringify([
    all(`SELECT ${FIELDS.join(",")}, date, amount_cents, direction, account_id FROM transactions WHERE id = @id`),
    all("SELECT category_id, amount_cents, note FROM splits WHERE transaction_id = @id ORDER BY 1, 2, 3"),
    all("SELECT tag_id FROM transaction_tags WHERE transaction_id = @id ORDER BY 1"),
    all(`SELECT payback_tx_id, expense_tx_id, amount_cents FROM payback_links
        WHERE payback_tx_id = @id OR expense_tx_id = @id ORDER BY 1, 2`),
    all("SELECT merchant_id, direction, category_id, treatment FROM filings WHERE transaction_id = @id"),
  ]);
}

/** Call once the answer is applied, so that a later change to any of these rows can be told apart. */
export const sealed = (db: Database, before: TxSnapshot[]): TxSnapshot[] =>
  before.map((s) => ({ ...s, after: stateOf(db, s.tx.id) }));

/** One entry per review action: everything it changed, as it was before. */
export function pushUndo(db: Database, snapshots: TxSnapshot[]): void {
  db.prepare("INSERT INTO undo_log (at, entry) VALUES (?, ?)").run(now(), JSON.stringify(snapshots));
}

export const canUndo = (db: Database) => db.prepare("SELECT 1 FROM undo_log LIMIT 1").get() !== undefined;

export const clearUndo = (db: Database) => void db.prepare("DELETE FROM undo_log").run();

function insertRow(db: Database, table: "splits" | "payback_links" | "filings", row: Row): void {
  // A row added since may have taken the old id.
  const taken = db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(row.id) !== undefined;
  const names = Object.keys(row).filter((n) => !(taken && n === "id")); // from SELECT * above
  db.prepare(`INSERT INTO ${table} (${names.join(",")}) VALUES (${names.map(() => "?").join(",")})`)
    .run(...names.map((n) => row[n]));
}

function restore(db: Database, s: TxSnapshot): void {
  const id = s.tx.id;
  db.prepare("DELETE FROM splits WHERE transaction_id = ?").run(id);
  db.prepare("DELETE FROM payback_links WHERE payback_tx_id = ?").run(id);
  db.prepare("DELETE FROM transaction_tags WHERE transaction_id = ?").run(id);
  db.prepare("DELETE FROM filings WHERE transaction_id = ?").run(id);
  db.prepare(`UPDATE transactions SET ${FIELDS.map((f) => `${f} = ?`).join(", ")} WHERE id = ?`)
    .run(...FIELDS.map((f) => s.tx[f]), id);
  for (const row of s.splits) insertRow(db, "splits", row);
  for (const row of s.links) insertRow(db, "payback_links", row);
  for (const tagId of s.tagIds) {
    db.prepare("INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)").run(id, tagId);
  }
  if (s.filing) insertRow(db, "filings", s.filing);
}

const TRIAL = Symbol("trial");

/**
 * Restores the rows of one entry that nobody has changed since. False, with nothing written, when the answered
 * row (the first) was changed or the old values are no longer allowed. `keep: false` only tries.
 */
function apply(db: Database, snapshots: TxSnapshot[], keep: boolean): number[] | false {
  const rows = snapshots.filter((s) => s.after === undefined || s.after === stateOf(db, s.tx.id));
  if (rows.length === 0 || rows[0] !== snapshots[0]) return false;
  try {
    db.transaction(() => {
      for (const s of rows) restore(db, s);
      if (!keep) throw TRIAL;
    })();
  } catch (error) {
    if (error !== TRIAL) {
      if (!String((error as { code?: unknown }).code).startsWith("SQLITE_CONSTRAINT")) throw error;
      return false;
    }
  }
  return rows.map((s) => s.tx.id);
}

const latest = (db: Database) =>
  db.prepare("SELECT id, entry FROM undo_log ORDER BY id DESC LIMIT 1").get() as
    { id: number; entry: string } | undefined;
const drop = (db: Database, id: number) => db.prepare("DELETE FROM undo_log WHERE id = ?").run(id);

/**
 * Drops entries from the top until the latest one can be undone, so that one which cannot never blocks the rest.
 * Returns the row answered by that entry, as it was before, or null when nothing is left.
 */
export function pruneUndo(db: Database): TxSnapshot | null {
  return db.transaction(() => {
    for (let last = latest(db); last; last = latest(db)) {
      const snapshots = JSON.parse(last.entry) as TxSnapshot[];
      if (apply(db, snapshots, false)) return snapshots[0]!;
      drop(db, last.id);
    }
    return null;
  })();
}

/** Restores the latest entry that can be, and returns the transaction ids it restored, or null when none can. */
export function undoLast(db: Database): number[] | null {
  return db.transaction(() => {
    if (!pruneUndo(db)) return null;
    const last = latest(db)!;
    const ids = apply(db, JSON.parse(last.entry) as TxSnapshot[], true) as number[];
    drop(db, last.id);
    return ids;
  })();
}
