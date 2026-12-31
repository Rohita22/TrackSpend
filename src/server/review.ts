import type { Database } from "@/db";
import { systemCategoryIds } from "@/db/repo/categories";
import { getSetting, setSetting } from "@/db/repo/settings";
import { getTransaction, getTransactions, listUnreviewed, updateTransaction } from "@/db/repo/transactions";
import { canUndo, clearUndo, pruneUndo, pushUndo, sealed, snapshotTransactions, undoLast } from "@/db/repo/undoLog";
import { RepoError } from "@/db/repo/util";
import type { FileInput, ReviewQueue, Transaction } from "@/shared/types";
import { matchDeposits } from "./deposits";
import { applyExtras, classify, decider, fileByUser, fileRemaining, forgetUndo, partnersOf } from "./filing";
import { withCounted } from "./money";
import { suggestions } from "./transfers";

const SESSION = "review.session";

/**
 * The round of review under way, kept in the database: every row that has waited in it, and the rows the user
 * answered, one entry per answer or skip.
 */
interface Session { seen: number[]; answered: number[] }

/** Brings the session up to date. A new round starts when all of the last one is filed and new rows arrive. */
function session(db: Database): Session {
  const waiting = db.prepare("SELECT id FROM transactions WHERE status = 'unreviewed'").pluck().all() as number[];
  const stored = JSON.parse(getSetting(db, SESSION) ?? "null") as Session | null;
  const unfinished = new Set(waiting);
  const kept = stored && !(waiting.length > 0 && !stored.seen.some((id) => unfinished.has(id))) ? stored : null;
  // Undo does not reach back into an earlier round.
  if (stored && !kept) clearUndo(db);
  const next = { seen: [...new Set([...(kept?.seen ?? []), ...waiting])], answered: kept?.answered ?? [] };
  setSetting(db, SESSION, JSON.stringify(next));
  return next;
}

const saveSession = (db: Database, s: Session) => setSetting(db, SESSION, JSON.stringify(s));

/** Counts one answer for this row. */
function answered(db: Database, txId: number): void {
  const s = session(db);
  saveSession(db, { ...s, answered: [...s.answered, txId] });
}

const ROLL_BACK = Symbol("roll back");

/**
 * How many answers these waiting rows need: they are answered one by one as the user would, and rows that follow
 * from an earlier answer never become a card. Which category is chosen makes no difference to what follows.
 * Everything is rolled back.
 */
export function countCards(db: Database, ids: number[]): number {
  if (ids.length === 0) return 0;
  let cards = 0;
  try {
    db.transaction(() => {
      const misc = systemCategoryIds(db);
      const transfers = new Set(suggestions(db).flatMap((s) => [s.outTx.id, s.inTx.id]));
      const stillWaiting = db.prepare("SELECT 1 FROM transactions WHERE id = ? AND status = 'unreviewed'");
      for (const tx of getTransactions(db, ids)) {
        if (!stillWaiting.get(tx.id)) continue;
        cards += 1;
        fileByUser(db, tx.id, transfers.has(tx.id)
          ? { treatment: "own_transfer" }
          : { categoryId: tx.direction === "out" ? misc.misc_out : misc.misc_in, treatment: "normal" }, "teach");
        if (tx.merchantId !== null) fileRemaining(db, tx.merchantId, tx.direction);
      }
      throw ROLL_BACK;
    })();
  } catch (error) {
    if (error !== ROLL_BACK) throw error;
  }
  return cards;
}

/** For "12 of 31": answers given in this round, and those still needed. */
function progress(db: Database, waiting: number[], importId: number | undefined) {
  const given = session(db).answered;
  const done = importId === undefined ? given.length : db.prepare(`SELECT COUNT(*) FROM json_each(?) a
      JOIN transactions t ON t.id = a.value WHERE t.import_id = ?`).pluck().get(JSON.stringify(given), importId) as number;
  const left = countCards(db, waiting);
  return { left, done, total: done + left };
}

/** Call after rows are removed wholesale (undoing an import), since ids can be used again. */
export const resetReviewSession = (db: Database) => setSetting(db, SESSION, null);

export function reviewQueue(db: Database, importId?: number): ReviewQueue {
  return db.transaction(() => {
    const judge = decider(db);
    const maybe = new Set(suggestions(db).flatMap((s) => [s.outTx.id, s.inTx.id]));
    const cards = withCounted(db, listUnreviewed(db, { importId })).map((tx) => {
      if (maybe.has(tx.id)) {
        return {
          tx, suggestedCategoryId: null, suggestedTreatment: "own_transfer" as const,
          reason: "The same amount moved between your accounts, but I cannot be sure which rows belong together",
        };
      }
      const d = judge(tx);
      return {
        tx,
        suggestedCategoryId: d.action === "file" ? d.categoryId : d.suggestedCategoryId,
        suggestedTreatment: d.action === "file" ? d.treatment : d.suggestedTreatment,
        reason: d.reason,
      };
    });
    const counts = progress(db, cards.map((c) => c.tx.id), importId);
    pruneUndo(db);
    return { cards, ...counts, canUndo: canUndo(db) };
  })();
}

/**
 * The rows that were filed without a question because of an answer given for `tx` in review, and still are as
 * that answer left them. The undo log says which: each entry starts with the card that was answered.
 */
function followersOf(db: Database, tx: Transaction): Transaction[] {
  const ids = db.prepare(`SELECT DISTINCT json_extract(e.value, '$.tx.id') FROM undo_log u, json_each(u.entry) e
      WHERE json_extract(u.entry, '$[0].tx.id') = ? AND e.key > 0
        AND json_extract(e.value, '$.tx.status') = 'unreviewed'`).pluck().all(tx.id) as number[];
  return getTransactions(db, ids).filter((t) => t.status === "filed" && t.filedBy === "auto"
    && t.merchantId === tx.merchantId && t.direction === tx.direction
    && t.categoryId === tx.categoryId && t.treatment === tx.treatment && t.splits.length === 0);
}

/** Whether the new answer is a different one from what `tx` has now. */
function corrects(db: Database, tx: Transaction, input: FileInput): boolean {
  const next = classify(db, tx, input);
  return !!input.splits?.length || next.categoryId !== tx.categoryId || next.treatment !== tx.treatment;
}

/**
 * Files one row as the user, lets what that teaches file the merchant's waiting rows, and logs it all for undo.
 * With `again`, the new answer replaces an earlier one, and the rows that followed the earlier one follow this
 * one instead, or come back to review. Returns the ids of the other rows changed.
 */
function fileAndLog(db: Database, tx: Transaction, input: FileInput, again = false): number[] {
  const txId = tx.id;
  // A payback link is the user's work on a row, and only normal spending can carry one.
  const followers = again && corrects(db, tx, input)
    ? followersOf(db, tx).filter((t) => t.paybacks.length === 0 || classify(db, tx, input).treatment === "normal")
      .map((t) => t.id)
    : [];
  // Everything this could change, as it is now.
  const waiting = tx.merchantId === null
    ? []
    : listUnreviewed(db, { merchantId: tx.merchantId, direction: tx.direction }).map((t) => t.id);
  // Filing an expense as something else drops its links, which are restored through the payback rows.
  const paybacks = tx.paybacks.filter((l) => l.expenseTxId === txId).map((l) => l.paybackTxId);
  const before = snapshotTransactions(db, [...new Set([txId, ...waiting, ...followers, ...paybacks])]);
  const paired = partnersOf(db, [txId]).length > 0;

  applyExtras(db, txId, input);
  // What the earlier answer taught goes with it, even when the new one (a split) teaches nothing.
  if (again) db.prepare("DELETE FROM filings WHERE transaction_id = ?").run(txId);
  fileByUser(db, txId, input, "teach");
  for (const id of followers) {
    updateTransaction(db, id, {
      status: "unreviewed", filedBy: null, reason: null, categoryId: null, treatment: "normal",
      autoFiledAtImport: false,
    });
  }
  const filed = tx.merchantId === null ? [] : fileRemaining(db, tx.merchantId, tx.direction);
  matchDeposits(db);
  const also = [...new Set([...followers, ...filed])];

  // Undo must never bring back a broken transfer as one side only, so breaking one cannot be undone.
  if (paired && partnersOf(db, [txId]).length === 0) forgetUndo(db, [txId]);
  else {
    const changed = new Set([txId, ...also, ...paybacks]);
    pushUndo(db, sealed(db, before.filter((s) => changed.has(s.tx.id))));
  }
  return also;
}

type Filed = { alsoFiled: Transaction[]; queue: ReviewQueue };

const answer = (db: Database, alsoIds: number[], importId?: number): Filed =>
  ({ alsoFiled: withCounted(db, getTransactions(db, alsoIds)), queue: reviewQueue(db, importId) });

export function fileCard(db: Database, txId: number, input: FileInput, importId?: number): Filed {
  const also = db.transaction(() => {
    const tx = getTransaction(db, txId);
    if (tx.status !== "unreviewed") throw new RepoError("This transaction has already been filed.", "conflict");
    answered(db, txId); // before filing, while the row still counts as waiting
    return fileAndLog(db, tx, input);
  })();
  return answer(db, also, importId);
}

/** Back in the pop-up: the form is the whole new answer for a card that was filed or skipped. */
export function refileCard(db: Database, txId: number, input: FileInput, importId?: number): Filed {
  const also = db.transaction(() => {
    const tx = getTransaction(db, txId);
    if (tx.status !== "filed") throw new RepoError("This transaction has not been filed yet.", "conflict");
    return fileAndLog(db, tx, {
      ...input, splits: input.splits ?? [], paybackLinks: input.paybackLinks ?? [], tags: input.tags ?? [],
      note: input.note ?? null, personName: input.personName ?? null,
    }, true);
  })();
  return answer(db, also, importId);
}

/**
 * Files this one row under Miscellaneous. No filing is written, so it teaches nothing and no other card is
 * touched; `skipped_at` marks it until it is filed properly.
 */
export function skipCard(db: Database, txId: number, importId?: number): ReviewQueue {
  db.transaction(() => {
    const tx = getTransaction(db, txId);
    if (tx.status !== "unreviewed") throw new RepoError("This transaction has already been filed.", "conflict");
    answered(db, txId);
    const before = snapshotTransactions(db, [txId]);
    const misc = systemCategoryIds(db)[tx.direction === "out" ? "misc_out" : "misc_in"];
    updateTransaction(db, txId, {
      status: "filed", filedBy: "user", reason: "You skipped this, so it went to Miscellaneous",
      categoryId: misc, treatment: "normal", skippedAt: new Date().toISOString(),
    });
    pushUndo(db, sealed(db, before));
  })();
  return reviewQueue(db, importId);
}

export function undoReview(db: Database, importId?: number): ReviewQueue {
  // Kept even when nothing turns out to be left: entries that cannot be undone are gone for good.
  const answeredRow = pruneUndo(db)?.tx;
  db.transaction(() => {
    if (!undoLast(db)) throw new RepoError("There is nothing to undo.", "conflict");
    // An answer's entry starts with a row that was waiting; a refile's starts with a filed one and takes nothing off.
    if (answeredRow?.status === "unreviewed") {
      const s = session(db);
      const at = s.answered.lastIndexOf(answeredRow.id);
      if (at >= 0) saveSession(db, { ...s, answered: s.answered.toSpliced(at, 1) });
    }
    matchDeposits(db);
  })();
  return reviewQueue(db, importId);
}
