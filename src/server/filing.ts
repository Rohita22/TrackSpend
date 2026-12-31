/**
 * Everything that files a transaction: by the user, or by `decide` for new and waiting rows.
 */
import type { Database } from "@/db";
import { getAccount } from "@/db/repo/accounts";
import { listCategories, systemCategoryIds } from "@/db/repo/categories";
import { pairInvestment } from "@/db/repo/filing";
import { addFiling, getKnowledge, listKnowledge } from "@/db/repo/learning";
import { findOrCreateMerchant, getMerchant } from "@/db/repo/merchants";
import { setPaybackLinks } from "@/db/repo/paybacks";
import { findOrCreatePerson } from "@/db/repo/people";
import { getTransaction, listUnreviewed, setSplits, setTags, updateTransaction } from "@/db/repo/transactions";
import { RepoError } from "@/db/repo/util";
import { cleanMerchant, decide } from "@/learning";
import { formatCents } from "@/shared/money";
import type {
  Category, CleanedMerchant, Decision, Direction, FileInput, MerchantKnowledge, Transaction, Treatment,
} from "@/shared/types";
import { today } from "./dates";

/** Added-by-hand rows have no bank text, so their merchant name is cleaned instead. */
export const cleanedFor = (tx: Pick<Transaction, "rawText" | "merchantName" | "bankType" | "direction">): CleanedMerchant =>
  cleanMerchant({ rawText: tx.rawText || tx.merchantName, bankType: tx.bankType, direction: tx.direction });

function userSaysBusiness(db: Database, merchantId: number): boolean {
  const { kind, kindLocked } = getMerchant(db, merchantId);
  return kindLocked && kind === "business";
}

/** Loads each thing once for a run of decisions. Make a new one after anything is learned. */
export function decider(db: Database) {
  const categories = new Map<number, Category>(listCategories(db).map((c) => [c.id, c]));
  const systemCategories = systemCategoryIds(db);
  const all = new Map<Direction, MerchantKnowledge[]>();
  return (tx: Transaction, cleaned: CleanedMerchant = cleanedFor(tx)): Decision => {
    let others = all.get(tx.direction);
    if (!others) all.set(tx.direction, (others = listKnowledge(db, tx.direction)));
    let known = tx.merchantId === null ? null : getKnowledge(db, tx.merchantId, tx.direction);
    // A row that reads as a person is asked about, whatever a shop or hand-added merchant of that name says.
    if (known && cleaned.kind === "person" && !userSaysBusiness(db, known.merchantId)) {
      known = { ...known, kind: "person" };
    }
    const decision = decide({
      direction: tx.direction,
      cleaned,
      known,
      others: others.filter((o) => o.merchantId !== tx.merchantId),
      systemCategories,
      categoryName: (id) => categories.get(id)?.name ?? "a removed category",
    });
    if (decision.action === "file" && decision.categoryId !== null && categories.get(decision.categoryId)?.archived) {
      return {
        action: "ask", suggestedCategoryId: null, suggestedTreatment: null,
        reason: `${decision.reason}, but that category is archived`,
      };
    }
    return decision;
  };
}

/** Files the row if `decide` says so. */
function autoFile(db: Database, tx: Transaction, judge: ReturnType<typeof decider>, cleaned?: CleanedMerchant): boolean {
  const decision = judge(tx, cleaned);
  if (decision.action !== "file") return false;
  updateTransaction(db, tx.id, {
    status: "filed", filedBy: "auto", reason: decision.reason, categoryId: decision.categoryId,
    treatment: decision.treatment, autoFiledAtImport: true, skippedAt: null,
  });
  return true;
}

/**
 * For freshly inserted bank rows (and only unreviewed ones): finds or creates each merchant, sets the payment
 * type, and files what needs no question. Returns the ids filed.
 */
export function fileNewTransactions(db: Database, ids: number[]): number[] {
  return db.transaction(() => {
    const rows = ids.map((id) => {
      let tx = getTransaction(db, id);
      const cleaned = cleanedFor(tx);
      if (tx.merchantId === null) {
        const merchant = findOrCreateMerchant(db, cleaned);
        updateTransaction(db, id, { merchantId: merchant.id, paymentType: cleaned.paymentType });
        tx = getTransaction(db, id);
      }
      return { tx, cleaned };
    });
    const judge = decider(db);
    return rows.filter(({ tx, cleaned }) => tx.status === "unreviewed" && autoFile(db, tx, judge, cleaned))
      .map(({ tx }) => tx.id);
  })();
}

/** After something was learned about a merchant: files its waiting rows that now need no question. */
export function fileRemaining(db: Database, merchantId: number, direction: Direction): number[] {
  const judge = decider(db);
  return listUnreviewed(db, { merchantId, direction }).filter((tx) => autoFile(db, tx, judge)).map((tx) => tx.id);
}

/** The other rows of the confirmed transfers that any of these rows is part of. */
export function partnersOf(db: Database, ids: number[]): number[] {
  return db.prepare(`SELECT CASE WHEN out_tx_id IN (SELECT value FROM json_each(@ids)) THEN in_tx_id ELSE out_tx_id END
      FROM transfer_pairs WHERE status = 'confirmed' AND (out_tx_id IN (SELECT value FROM json_each(@ids))
        OR in_tx_id IN (SELECT value FROM json_each(@ids)))`)
    .pluck().all({ ids: JSON.stringify(ids) }) as number[];
}

/** Drops review-undo entries touching these rows, so that undo can never break a pair or bring one back. */
export function forgetUndo(db: Database, ids: number[]): void {
  db.prepare(`DELETE FROM undo_log WHERE EXISTS (SELECT 1 FROM json_each(undo_log.entry) e
      WHERE json_extract(e.value, '$.tx.id') IN (SELECT value FROM json_each(?)))`).run(JSON.stringify(ids));
}

/**
 * For the side left behind when a transfer is broken up: back to review, so it is not left out of the totals
 * unnoticed. Rows that are gone, or no longer `own_transfer`, are left as they are.
 */
export function sendToReview(db: Database, ids: number[]): void {
  const stranded = db.prepare("SELECT 1 FROM transactions WHERE id = ? AND treatment = 'own_transfer'");
  for (const id of ids) {
    if (!stranded.get(id)) continue;
    updateTransaction(db, id, {
      status: "unreviewed", filedBy: null, reason: null, categoryId: null, treatment: "normal", skippedAt: null,
    });
    db.prepare("DELETE FROM filings WHERE transaction_id = ? AND treatment = 'own_transfer'").run(id);
    forgetUndo(db, [id]);
  }
}

export function checkCategory(db: Database, categoryId: number, direction: Direction, treatment: Treatment): void {
  const row = db.prepare("SELECT kind, name FROM categories WHERE id = ?").get(categoryId) as
    { kind: "spending" | "income"; name: string } | undefined;
  if (!row) throw new RepoError("That category does not exist.");
  if (treatment === "investment") return;
  const wanted = direction === "out" ? "spending" : "income";
  if (row.kind !== wanted) {
    throw new RepoError(`Money ${direction} needs ${wanted === "income" ? "a money-in" : "a spending"} category; ${row.name} is not one.`);
  }
}

export type ClassInput = Partial<Pick<FileInput, "categoryId" | "treatment" | "splits" | "paybackLinks">>;
export interface Classification { categoryId: number | null; treatment: Treatment }

/** The category and treatment a change leads to, before anything is written. */
export function classify(db: Database, tx: Transaction, input: ClassInput): Classification {
  const treatment = input.treatment ?? (input.paybackLinks?.length ? "payback" : undefined);
  if (treatment && treatment !== "normal" && treatment !== "investment") return { categoryId: null, treatment };
  if (input.splits?.length) {
    const largest = [...input.splits].sort((a, b) => b.amountCents - a.amountCents)[0]!;
    return { categoryId: largest.categoryId, treatment: "normal" };
  }
  // A null category next to a treatment means "not chosen", not "remove it".
  const categoryId = input.categoryId ?? undefined;
  return pairInvestment(db, { categoryId, treatment }, tx);
}

/** Skipped in review and not filed properly since. */
export const isSkipped = (db: Database, id: number) =>
  db.prepare("SELECT 1 FROM transactions WHERE id = ? AND skipped_at IS NOT NULL").get(id) !== undefined;

/** `teach`: the filing counts for next time. `once`: it does not, and what the row taught before stays. */
export type Teach = "teach" | "once";

/**
 * Files one transaction as the user: category, treatment, splits and payback links, and removes links and
 * transfer pairs that no longer apply.
 */
export function fileByUser(db: Database, id: number, input: ClassInput, teach: Teach): void {
  db.transaction(() => {
    const tx = getTransaction(db, id);
    const { categoryId, treatment } = classify(db, tx, input);
    const splits = input.splits;

    if (treatment === "normal" || treatment === "investment") {
      if (categoryId === null) throw new RepoError("Choose a category.");
      checkCategory(db, categoryId, tx.direction, treatment);
    }
    if (treatment === "payback" && tx.direction !== "in") throw new RepoError("Only money in can be a payback.");
    if (input.paybackLinks?.length && treatment !== "payback") {
      throw new RepoError("Only a payback can be linked to expenses.");
    }
    if (splits?.length) {
      if (treatment !== "normal") throw new RepoError("Only normal spending or income can be split.");
      const investment = systemCategoryIds(db).investment;
      for (const part of splits) {
        if (part.categoryId === investment) throw new RepoError("Investment cannot be a split part.");
        checkCategory(db, part.categoryId, tx.direction, "normal");
      }
    }

    const dropSplits = splits !== undefined || treatment !== "normal"
      || (input.categoryId != null && input.categoryId !== tx.categoryId);
    if (dropSplits) setSplits(db, id, []);
    if (treatment !== "payback") db.prepare("DELETE FROM payback_links WHERE payback_tx_id = ?").run(id);
    if (treatment !== "normal") db.prepare("DELETE FROM payback_links WHERE expense_tx_id = ?").run(id);
    if (treatment !== "own_transfer") {
      const partners = partnersOf(db, [id]);
      // Kept as dismissed, so the same pair is not suggested again.
      db.prepare(`UPDATE transfer_pairs SET status = 'dismissed'
          WHERE status = 'confirmed' AND (out_tx_id = ? OR in_tx_id = ?)`).run(id, id);
      sendToReview(db, partners);
    }

    updateTransaction(db, id, {
      status: "filed", filedBy: "user", reason: "You filed this", categoryId, treatment, skippedAt: null,
    });
    if (splits?.length) setSplits(db, id, splits);
    if (input.paybackLinks !== undefined && treatment === "payback") linkPaybacks(db, id, input.paybackLinks);

    if (tx.merchantId !== null) {
      const has = db.prepare("SELECT 1 FROM filings WHERE transaction_id = ?").get(id) !== undefined;
      // A split has no single category to learn from.
      // Nor does a person's row renamed to a shop say anything about the shop.
      const stray = cleanedFor(tx).kind === "person" && tx.merchantKind !== "person"
        && !userSaysBusiness(db, tx.merchantId);
      const teaches = teach === "teach" && !stray && !splits?.length && getTransaction(db, id).splits.length === 0;
      if (teaches || !has) {
        addFiling(db, {
          transactionId: id, merchantId: tx.merchantId, direction: tx.direction, categoryId, treatment,
          date: today(), teaches,
        });
      }
    }
  })();
}

function linkPaybacks(db: Database, id: number, links: { expenseTxId: number; amountCents: number }[]): void {
  const payback = getTransaction(db, id);
  const { currency } = getAccount(db, payback.accountId);
  if (new Set(links.map((l) => l.expenseTxId)).size !== links.length) {
    throw new RepoError("Each expense can be linked only once.");
  }
  if (links.reduce((sum, l) => sum + l.amountCents, 0) > payback.amountCents) {
    throw new RepoError(`The linked amounts are more than the ${formatCents(payback.amountCents)} received.`);
  }
  for (const link of links) {
    const expense = getTransaction(db, link.expenseTxId);
    if (expense.direction !== "out" || expense.treatment !== "normal") {
      throw new RepoError("A payback can only be linked to a normal expense.");
    }
    if (getAccount(db, expense.accountId).currency !== currency) {
      throw new RepoError("A payback can only be linked to an expense in the same currency.");
    }
    const others = expense.paybacks
      .filter((l) => l.expenseTxId === expense.id && l.paybackTxId !== id)
      .reduce((sum, l) => sum + l.amountCents, 0);
    if (link.amountCents > expense.amountCents - others) {
      throw new RepoError(`Only ${formatCents(expense.amountCents - others)} of that expense can still be paid back.`);
    }
  }
  setPaybackLinks(db, id, links);
}

/** Person, note and tags. Fields left out stay as they are. */
export function applyExtras(db: Database, id: number, input: Partial<FileInput>): void {
  const { personName, note, tags } = input;
  if (personName !== undefined) {
    updateTransaction(db, id, { personId: personName?.trim() ? findOrCreatePerson(db, personName) : null });
  }
  if (note !== undefined) updateTransaction(db, id, { note: note?.trim() || null });
  if (tags !== undefined) setTags(db, id, tags);
}
