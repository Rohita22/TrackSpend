import type { Direction, IsoDate, PaybackLink, Split, Tag, Transaction, Treatment } from "@/shared/types";
import type { Database } from "../connection";
import { pairInvestment } from "./filing";
import { findOrCreateTag } from "./people";
import { RepoError, updateById } from "./util";

export interface NewTransaction {
  accountId: number;
  /** null or left out = added by hand. */
  importId?: number | null;
  seq?: number | null;
  date: IsoDate;
  valueDate?: IsoDate | null;
  purchaseDate?: IsoDate | null;
  direction: Direction;
  amountCents: number;
  balanceCents?: number | null;
  merchantId?: number | null;
  bankType?: string;
  paymentType?: string;
  rawText?: string;
  originalCurrency?: string | null;
  originalAmount?: string | null;
  feeForTxId?: number | null;
}

export interface TransactionPatch {
  accountId?: number;
  date?: IsoDate;
  direction?: Direction;
  amountCents?: number;
  merchantId?: number | null;
  paymentType?: string;
  feeForTxId?: number | null;
  status?: "unreviewed" | "filed";
  filedBy?: "user" | "auto" | null;
  reason?: string | null;
  categoryId?: number | null;
  treatment?: Treatment;
  personId?: number | null;
  note?: string | null;
  autoFiledAtImport?: boolean;
  skippedAt?: string | null;
}

const COLUMNS: Record<keyof TransactionPatch, string> = {
  accountId: "account_id", date: "date", direction: "direction", amountCents: "amount_cents",
  merchantId: "merchant_id", paymentType: "payment_type", feeForTxId: "fee_for_tx_id", status: "status",
  filedBy: "filed_by", reason: "reason", categoryId: "category_id", treatment: "treatment",
  personId: "person_id", note: "note", autoFiledAtImport: "auto_filed_at_import", skippedAt: "skipped_at",
};

export function insertTransaction(db: Database, t: NewTransaction): number {
  return Number(
    db.prepare(`INSERT INTO transactions (account_id, import_id, seq, date, value_date, purchase_date, direction,
        amount_cents, balance_cents, merchant_id, bank_type, payment_type, raw_text, original_currency,
        original_amount, fee_for_tx_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(t.accountId, t.importId ?? null, t.seq ?? null, t.date, t.valueDate ?? null, t.purchaseDate ?? null,
        t.direction, t.amountCents, t.balanceCents ?? null, t.merchantId ?? null, t.bankType ?? "",
        t.paymentType ?? "", t.rawText ?? "", t.originalCurrency ?? null, t.originalAmount ?? null,
        t.feeForTxId ?? null).lastInsertRowid,
  );
}

/**
 * Changes only the fields given. Keeps Investment category and treatment together, and drops splits that no
 * longer fit (the amount changed, or the row became an investment).
 */
export function updateTransaction(db: Database, id: number, patch: TransactionPatch): void {
  db.transaction(() => {
    const current = db.prepare(`SELECT category_id AS categoryId, treatment, amount_cents AS amountCents
        FROM transactions WHERE id = ?`).get(id) as
      { categoryId: number | null; treatment: Treatment; amountCents: number } | undefined;
    if (!current) throw new RepoError("No such transaction.", "not_found");
    let change = patch;
    if (patch.categoryId !== undefined || patch.treatment !== undefined) {
      change = { ...patch, ...pairInvestment(db, patch, current) };
    }
    const amountChanged = change.amountCents !== undefined && change.amountCents !== current.amountCents;
    if (amountChanged || change.treatment === "investment") {
      db.prepare("DELETE FROM splits WHERE transaction_id = ?").run(id);
    }
    updateById(db, "transactions", COLUMNS, id, change);
  })();
}

/** Only rows added by hand can be deleted; imported ones go with their import. */
export function deleteManualTransaction(db: Database, id: number): void {
  const result = db.prepare("DELETE FROM transactions WHERE id = ? AND import_id IS NULL").run(id);
  if (result.changes === 0) throw new RepoError("Only transactions added by hand can be deleted.", "conflict");
}

/** Replaces the parts. An empty list removes the split. */
export function setSplits(
  db: Database, txId: number, parts: { categoryId: number; amountCents: number; note?: string | null }[],
): void {
  db.transaction(() => {
    const amount = db.prepare("SELECT amount_cents FROM transactions WHERE id = ?").pluck().get(txId) as
      number | undefined;
    if (amount === undefined) throw new RepoError("No such transaction.", "not_found");
    if (parts.length && parts.reduce((sum, p) => sum + p.amountCents, 0) !== amount) {
      throw new RepoError("The parts must add up to the full amount.");
    }
    db.prepare("DELETE FROM splits WHERE transaction_id = ?").run(txId);
    const insert = db.prepare("INSERT INTO splits (transaction_id, category_id, amount_cents, note) VALUES (?,?,?,?)");
    for (const p of parts) insert.run(txId, p.categoryId, p.amountCents, p.note ?? null);
  })();
}

export function addTags(db: Database, txIds: number[], names: string[]): void {
  db.transaction(() => {
    const tagIds = names.filter((n) => n.trim()).map((n) => findOrCreateTag(db, n));
    const insert = db.prepare("INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)");
    for (const txId of txIds) for (const tagId of tagIds) insert.run(txId, tagId);
  })();
}

export function setTags(db: Database, txId: number, names: string[]): void {
  db.transaction(() => {
    db.prepare("DELETE FROM transaction_tags WHERE transaction_id = ?").run(txId);
    addTags(db, [txId], names);
  })();
}

/**
 * Columns and joins that `toTransactions` needs. For the query builder:
 * `${TX_SELECT} WHERE ... ORDER BY ...`, using aliases t (transactions), m (merchants), p (people), c (categories).
 */
export const TX_SELECT = `
  SELECT t.id, t.account_id AS accountId, t.import_id AS importId, t.date, t.value_date AS valueDate,
    t.purchase_date AS purchaseDate, t.direction, t.amount_cents AS amountCents, t.balance_cents AS balanceCents,
    t.merchant_id AS merchantId, COALESCE(m.name, '') AS merchantName,
    COALESCE(m.kind, 'business') AS merchantKind, t.bank_type AS bankType, t.payment_type AS paymentType,
    t.raw_text AS rawText, t.original_currency AS originalCurrency, t.original_amount AS originalAmount,
    t.fee_for_tx_id AS feeForTxId, t.status, t.filed_by AS filedBy, t.reason, t.category_id AS categoryId,
    t.treatment, t.person_id AS personId, p.name AS personName, t.note
  FROM transactions t
  LEFT JOIN merchants m ON m.id = t.merchant_id
  LEFT JOIN people p ON p.id = t.person_id
  LEFT JOIN categories c ON c.id = t.category_id`;

export type TxRow = Omit<Transaction, "tags" | "splits" | "paybacks" | "countedCents">;

/** Adds tags, splits and payback links with one query each. `countedCents` starts at 0 for the caller to set. */
export function toTransactions(db: Database, rows: TxRow[]): Transaction[] {
  const out: Transaction[] = rows.map((r) => ({ ...r, tags: [], splits: [], paybacks: [], countedCents: 0 }));
  if (out.length === 0) return out;
  const byId = new Map(out.map((t) => [t.id, t]));
  // One bound JSON array, so a long list never hits the parameter limit.
  const ids = JSON.stringify([...byId.keys()]);
  const IN = "(SELECT value FROM json_each(?))";

  const tags = db.prepare(`SELECT tt.transaction_id AS txId, g.id, g.name FROM transaction_tags tt
      JOIN tags g ON g.id = tt.tag_id WHERE tt.transaction_id IN ${IN} ORDER BY g.name`)
    .all(ids) as (Tag & { txId: number })[];
  for (const { txId, ...tag } of tags) byId.get(txId)!.tags.push(tag);

  const splits = db.prepare(`SELECT transaction_id AS txId, id, category_id AS categoryId,
      amount_cents AS amountCents, note FROM splits WHERE transaction_id IN ${IN} ORDER BY id`)
    .all(ids) as (Split & { txId: number })[];
  for (const { txId, ...split } of splits) byId.get(txId)!.splits.push(split);

  const links = db.prepare(`SELECT id, payback_tx_id AS paybackTxId, expense_tx_id AS expenseTxId,
      amount_cents AS amountCents FROM payback_links
      WHERE payback_tx_id IN ${IN} OR expense_tx_id IN ${IN} ORDER BY id`)
    .all(ids, ids) as PaybackLink[];
  for (const link of links) {
    byId.get(link.paybackTxId)?.paybacks.push(link);
    byId.get(link.expenseTxId)?.paybacks.push(link);
  }
  return out;
}

/** In the order of `ids`; missing ids are left out. */
export function getTransactions(db: Database, ids: number[]): Transaction[] {
  const rows = db.prepare(`${TX_SELECT} WHERE t.id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(ids)) as TxRow[];
  const byId = new Map(toTransactions(db, rows).map((t) => [t.id, t]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export function getTransaction(db: Database, id: number): Transaction {
  const [tx] = getTransactions(db, [id]);
  if (!tx) throw new RepoError("No such transaction.", "not_found");
  return tx;
}

/** The review queue order: skipped cards go to the end, otherwise oldest first. */
export function listUnreviewed(
  db: Database, filter: { importId?: number; merchantId?: number; direction?: Direction } = {},
): Transaction[] {
  const rows = db.prepare(`${TX_SELECT} WHERE t.status = 'unreviewed'
      AND (@importId IS NULL OR t.import_id = @importId)
      AND (@merchantId IS NULL OR t.merchant_id = @merchantId)
      AND (@direction IS NULL OR t.direction = @direction)
      ORDER BY t.skipped_at IS NOT NULL, t.skipped_at, t.date, t.import_id, t.seq, t.id`)
    .all({ importId: filter.importId ?? null, merchantId: filter.merchantId ?? null,
      direction: filter.direction ?? null }) as TxRow[];
  return toTransactions(db, rows);
}

/** Matches `ExistingRow` for findDuplicates: one account, within the dates given. */
export function existingRows(
  db: Database, accountId: number, from: IsoDate, to: IsoDate,
): { id: number; date: IsoDate; direction: Direction; amountCents: number; rawText: string; balanceCents: number | null }[] {
  return db.prepare(`SELECT id, date, direction, amount_cents AS amountCents, raw_text AS rawText,
      balance_cents AS balanceCents FROM transactions
      WHERE account_id = ? AND date BETWEEN ? AND ? ORDER BY date, id`)
    .all(accountId, from, to) as ReturnType<typeof existingRows>;
}
