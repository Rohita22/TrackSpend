/** Own transfers: marked automatically when certain, suggested when not, and "Not a transfer". */
import type { Database } from "@/db";
import { getTransaction, getTransactions, updateTransaction } from "@/db/repo/transactions";
import { confirmTransfer, dismissTransfer, transferCandidates } from "@/db/repo/transfers";
import { RepoError } from "@/db/repo/util";
import { readableDate } from "@/parsers/check";
import type { Transaction, TransferSuggestion } from "@/shared/types";
import { daysBetween } from "./dates";
import { matchDeposits } from "./deposits";
import { cleanedFor, fileNewTransactions, forgetUndo, sendToReview } from "./filing";
import { withCounted } from "./money";

const MAX_DAYS = 3;

/**
 * Money that can be a move between accounts: a bank transfer or a PayNow to a person. Never card, NETS, ATM,
 * GIRO, interest, rebate, fee or broker rows, or PayNow to a business.
 */
export function transferLike(tx: Transaction): boolean {
  const cleaned = cleanedFor(tx);
  if (cleaned.system !== null || cleaned.kind === "system" || /PayNow-(UEN|QR)/i.test(tx.rawText)) return false;
  return tx.paymentType === "PayNow" || tx.paymentType === "Bank transfer"
    || (tx.paymentType === "Other" && /\bFAST\b|TRANSFER|\bIB:/i.test(`${tx.bankType} ${tx.rawText}`));
}

interface Pair { id: number; outTxId: number; inTxId: number }

/** Confirmed pairs that the app marked itself. */
export function autoPairs(db: Database): Pair[] {
  return db.prepare(`SELECT p.id, p.out_tx_id AS outTxId, p.in_tx_id AS inTxId FROM transfer_pairs p
      JOIN transactions o ON o.id = p.out_tx_id JOIN transactions i ON i.id = p.in_tx_id
      WHERE p.status = 'confirmed' AND o.filed_by = 'auto' AND i.filed_by = 'auto'
      ORDER BY o.date, o.id`).all() as Pair[];
}

const key = (outTxId: number, inTxId: number) => `${outTxId} ${inTxId}`;

/** The pairs where each row has exactly one possible partner, among everything saved so far. */
function certainPairs(db: Database): [Transaction, Transaction][] {
  const marked = autoPairs(db);
  const ids = db.prepare(`SELECT t.id FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE a.currency = 'SGD' AND t.filed_by IS NOT 'user'
        AND (t.treatment = 'normal' OR t.id IN (SELECT value FROM json_each(@marked)))
        AND NOT EXISTS (SELECT 1 FROM payback_links l WHERE l.payback_tx_id = t.id OR l.expense_tx_id = t.id)
      ORDER BY t.date, t.id`).pluck()
    .all({ marked: JSON.stringify(marked.flatMap((p) => [p.outTxId, p.inTxId])) }) as number[];
  const rows = getTransactions(db, ids).filter(transferLike);
  const dismissed = new Set((db.prepare(
    "SELECT out_tx_id AS o, in_tx_id AS i FROM transfer_pairs WHERE status = 'dismissed'",
  ).all() as { o: number; i: number }[]).map((p) => key(p.o, p.i)));

  const incoming = new Map<number, Transaction[]>();
  for (const t of rows) if (t.direction === "in") incoming.set(t.amountCents, [...(incoming.get(t.amountCents) ?? []), t]);
  const possible = rows.filter((t) => t.direction === "out").flatMap((out) =>
    (incoming.get(out.amountCents) ?? [])
      .filter((into) => into.accountId !== out.accountId && Math.abs(daysBetween(out.date, into.date)) <= MAX_DAYS
        && !dismissed.has(key(out.id, into.id)))
      .map((into): [Transaction, Transaction] => [out, into]));
  const partners = new Map<number, number>();
  for (const [out, into] of possible) {
    partners.set(out.id, (partners.get(out.id) ?? 0) + 1);
    partners.set(into.id, (partners.get(into.id) ?? 0) + 1);
  }
  return possible.filter(([out, into]) => partners.get(out.id) === 1 && partners.get(into.id) === 1);
}

/**
 * Run after every bank statement is saved. Looks at everything saved, so the order of the uploads makes no
 * difference: a pair marked earlier that now has a second possible partner goes back to review.
 */
export function markTransfers(db: Database): void {
  db.transaction(() => {
    const certain = certainPairs(db);
    const wanted = new Set(certain.map(([o, i]) => key(o.id, i.id)));
    const marked = autoPairs(db);
    const doubtful = marked.filter((p) => !wanted.has(key(p.outTxId, p.inTxId)));
    for (const pair of doubtful) {
      db.prepare("DELETE FROM transfer_pairs WHERE id = ?").run(pair.id);
      const ids = [pair.outTxId, pair.inTxId];
      sendToReview(db, ids);
      for (const id of ids) updateTransaction(db, id, { autoFiledAtImport: false });
      fileNewTransactions(db, ids); // what it would have been without the pair
    }

    const already = new Set(marked.map((p) => key(p.outTxId, p.inTxId)));
    const bank = db.prepare("SELECT bank FROM accounts WHERE id = ?").pluck();
    for (const [out, into] of certain) {
      if (already.has(key(out.id, into.id))) continue;
      db.prepare(`INSERT INTO transfer_pairs (out_tx_id, in_tx_id, status) VALUES (?, ?, 'confirmed')
          ON CONFLICT(out_tx_id, in_tx_id) DO UPDATE SET status = 'confirmed'`).run(out.id, into.id);
      const reason = `Same amount left ${bank.get(out.accountId) as string} on ${readableDate(out.date)} and reached ${
        bank.get(into.accountId) as string} on ${readableDate(into.date)}`;
      for (const id of [out.id, into.id]) {
        updateTransaction(db, id, {
          status: "filed", filedBy: "auto", reason, categoryId: null, treatment: "own_transfer",
          autoFiledAtImport: true, skippedAt: null,
        });
      }
      forgetUndo(db, [out.id, into.id]);
    }
  })();
}

function withRows(db: Database, pairs: { outTxId: number; inTxId: number }[]): TransferSuggestion[] {
  const txs = withCounted(db, getTransactions(db, [...new Set(pairs.flatMap((p) => [p.outTxId, p.inTxId]))]));
  const byId = new Map(txs.map((t) => [t.id, t]));
  return pairs.map((p) => {
    const outTx = byId.get(p.outTxId)!;
    const inTx = byId.get(p.inTxId)!;
    return { outTx, inTx, daysApart: Math.abs(daysBetween(outTx.date, inTx.date)) };
  });
}

export const ownTransfers = (db: Database): TransferSuggestion[] => withRows(db, autoPairs(db));

/** Possible pairs still to be decided. A row the user filed as something else is not offered. */
export function suggestions(db: Database): TransferSuggestion[] {
  const open = (t: Transaction) => transferLike(t) && !(t.filedBy === "user" && t.treatment !== "own_transfer");
  return withRows(db, transferCandidates(db, MAX_DAYS)).filter((s) => open(s.outTx) && open(s.inTx));
}

/** "confirm" pairs two rows. "dismiss" is "Not a transfer": remembered, and a marked pair goes back to review. */
export function decideTransfer(db: Database, outTxId: number, inTxId: number, action: "confirm" | "dismiss"): void {
  db.transaction(() => {
    const out = getTransaction(db, outTxId);
    const into = getTransaction(db, inTxId);
    if (out.direction !== "out" || into.direction !== "in") {
      throw new RepoError("A transfer pairs money out with money in.");
    }
    if (action === "dismiss") {
      const confirmed = db.prepare(
        "SELECT 1 FROM transfer_pairs WHERE out_tx_id = ? AND in_tx_id = ? AND status = 'confirmed'",
      ).get(outTxId, inTxId) !== undefined;
      dismissTransfer(db, outTxId, inTxId);
      if (confirmed) {
        sendToReview(db, [outTxId, inTxId]);
        matchDeposits(db);
      }
      return;
    }
    const currency = db.prepare("SELECT currency FROM accounts WHERE id = ?").pluck();
    if (out.accountId === into.accountId || out.amountCents !== into.amountCents
      || currency.get(out.accountId) !== currency.get(into.accountId)) {
      throw new RepoError("A transfer needs the same amount and currency in two different accounts.");
    }
    const taken = db.prepare(
      "SELECT 1 FROM transfer_pairs WHERE status = 'confirmed' AND (out_tx_id = ? OR in_tx_id = ?)",
    ).get(outTxId, inTxId);
    if (taken) throw new RepoError("One of these is already part of a transfer.", "conflict");
    db.prepare("DELETE FROM payback_links WHERE payback_tx_id IN (?, ?) OR expense_tx_id IN (?, ?)")
      .run(outTxId, inTxId, outTxId, inTxId);
    confirmTransfer(db, outTxId, inTxId);
    for (const id of [outTxId, inTxId]) updateTransaction(db, id, { skippedAt: null });
    forgetUndo(db, [outTxId, inTxId]);
    matchDeposits(db);
  })();
}
