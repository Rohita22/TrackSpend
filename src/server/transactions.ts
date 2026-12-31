import type { Database } from "@/db";
import { listAccounts, getAccount } from "@/db/repo/accounts";
import { listCategories, systemCategoryIds } from "@/db/repo/categories";
import { setRule } from "@/db/repo/learning";
import { findOrCreateMerchant, getMerchant } from "@/db/repo/merchants";
import {
  addTags, deleteManualTransaction, getTransaction, insertTransaction, updateTransaction,
} from "@/db/repo/transactions";
import { clearUndo } from "@/db/repo/undoLog";
import { RepoError } from "@/db/repo/util";
import { cleanMerchant } from "@/learning";
import { readableDate } from "@/parsers/check";
import { formatCents, type Cents } from "@/shared/money";
import type { Direction, FileInput, PaybackCandidates, Transaction, Treatment, TxFilter } from "@/shared/types";
import { addDays, today } from "./dates";
import { matchDeposits } from "./deposits";
import {
  applyExtras, classify, fileByUser, fileRemaining, isSkipped, partnersOf, sendToReview, type ClassInput,
  type Classification,
} from "./filing";
import { queryTransactions, totals, withCounted } from "./money";

export function listTransactions(db: Database, filter: TxFilter, limit = 200, offset = 0) {
  const rows = queryTransactions(db, filter);
  return { rows: rows.slice(offset, offset + limit), total: rows.length, ...totals(rows) };
}

export const one = (db: Database, id: number) => withCounted(db, [getTransaction(db, id)])[0]!;

export type NewManual = FileInput & {
  accountId: number; date: string; direction: Direction; amountCents: Cents; merchantName: string;
};

function merchantFor(db: Database, name: string, direction: Direction) {
  const cleaned = cleanMerchant({ rawText: name, bankType: "", direction });
  return { cleaned, merchant: findOrCreateMerchant(db, cleaned) };
}

export function addTransaction(db: Database, input: NewManual): Transaction {
  const id = db.transaction(() => {
    getAccount(db, input.accountId);
    const { cleaned, merchant } = merchantFor(db, input.merchantName, input.direction);
    const id = insertTransaction(db, {
      accountId: input.accountId, date: input.date, direction: input.direction, amountCents: input.amountCents,
      merchantId: merchant.id, paymentType: cleaned.paymentType,
    });
    applyExtras(db, id, input);
    fileByUser(db, id, input, "teach");
    fileRemaining(db, merchant.id, input.direction);
    matchDeposits(db);
    return id;
  })();
  return one(db, id);
}

export type TxEdit = Partial<FileInput> & {
  merchantName?: string;
  scope?: "once" | "always";
  updatePast?: boolean;
  date?: string;
  amountCents?: Cents;
  direction?: Direction;
  accountId?: number;
};

const sameList = <T>(a: T[], b: T[], key: (x: T) => string) =>
  a.length === b.length && a.map(key).sort().join() === b.map(key).sort().join();

/**
 * The filed rows that "Always" with "fix past ones" changes. Splits, links and transfers are the user's own work
 * on a row, so those rows are left alone.
 */
function pastRows(
  db: Database, merchantId: number, direction: Direction, { categoryId, treatment }: Classification, exceptId: number,
): number[] {
  return db.prepare(`SELECT id FROM transactions t WHERE merchant_id = @merchantId AND direction = @direction
      AND status = 'filed' AND id <> @exceptId AND treatment NOT IN ('own_transfer', 'payback')
      AND (category_id IS NOT @categoryId OR treatment <> @treatment)
      AND NOT EXISTS (SELECT 1 FROM splits s WHERE s.transaction_id = t.id)
      AND (@treatment = 'normal' OR NOT EXISTS (SELECT 1 FROM payback_links l WHERE l.expense_tx_id = t.id))`)
    .pluck().all({ merchantId, direction, exceptId, categoryId, treatment }) as number[];
}

/** How many rows "Always" would change if this row were filed this way. 0 where there can be no rule. */
export function pastCount(db: Database, id: number, input: ClassInput): { count: number } {
  const tx = getTransaction(db, id);
  const { categoryId, treatment } = classify(db, tx, input);
  const ruled = treatment === "pass_through" || (categoryId !== null && (treatment === "normal" || treatment === "investment"));
  if (!ruled || tx.merchantId === null || getMerchant(db, tx.merchantId).kind === "person") return { count: 0 };
  return { count: pastRows(db, tx.merchantId, tx.direction, { categoryId, treatment }, id).length };
}

/** "Always": sets the rule and, when asked, brings the merchant's earlier filed rows in line. Returns how many. */
export function applyRule(
  db: Database, merchantId: number, direction: Direction, to: Classification, updatePast: boolean, exceptId = 0,
): number {
  const merchant = getMerchant(db, merchantId);
  if (merchant.kind === "person") {
    throw new RepoError(`${merchant.name} is a person, so there is no "Always": you are asked every time.`);
  }
  if (to.treatment === "payback" || to.treatment === "own_transfer") {
    throw new RepoError("Paybacks and own transfers need their matching transaction, so they cannot be a rule.");
  }
  // `to` may be a whole transaction, so only these two are taken from it.
  const rule = { categoryId: to.treatment === "pass_through" ? null : to.categoryId, treatment: to.treatment };
  setRule(db, { merchantId, direction, ...rule, setOn: today() });
  if (!updatePast) return 0;

  const ids = pastRows(db, merchantId, direction, rule, exceptId);
  const name = rule.treatment === "pass_through"
    ? "pass-through"
    : listCategories(db).find((c) => c.id === rule.categoryId)!.name;
  for (const id of ids) {
    // A skipped row that now has a real category is no longer marked as skipped.
    updateTransaction(db, id, { ...rule, reason: `You set ${merchant.name} to always be ${name}`, skippedAt: null });
  }
  return ids.length;
}

export function editTransaction(db: Database, id: number, edit: TxEdit): { tx: Transaction; updatedPast: number } {
  const updatedPast = db.transaction(() => {
    let tx = getTransaction(db, id);

    const moved = (["date", "amountCents", "direction", "accountId"] as const)
      .filter((key) => edit[key] !== undefined && edit[key] !== tx[key]);
    if (moved.length) {
      if (tx.importId !== null) {
        throw new RepoError("The date, amount, direction and account of an imported row come from the statement.", "conflict");
      }
      const newCurrency = edit.accountId !== undefined
        && getAccount(db, edit.accountId).currency !== getAccount(db, tx.accountId).currency;
      // A different amount, direction or account no longer makes the same transfer.
      const partners = moved.some((key) => key !== "date") ? partnersOf(db, [id]) : [];
      if (partners.length) {
        db.prepare("DELETE FROM transfer_pairs WHERE status = 'confirmed' AND (out_tx_id = ? OR in_tx_id = ?)")
          .run(id, id);
        sendToReview(db, partners);
      }
      if (moved.includes("direction") || newCurrency) {
        db.prepare("DELETE FROM payback_links WHERE payback_tx_id = ? OR expense_tx_id = ?").run(id, id);
      }
      if (moved.includes("direction")) {
        db.prepare("DELETE FROM transfer_pairs WHERE out_tx_id = ? OR in_tx_id = ?").run(id, id);
      }
      updateTransaction(db, id, Object.fromEntries(moved.map((key) => [key, edit[key]])));
    }
    if (edit.merchantName !== undefined && edit.merchantName.trim() !== tx.merchantName) {
      const { merchant } = merchantFor(db, edit.merchantName.trim(), edit.direction ?? tx.direction);
      updateTransaction(db, id, { merchantId: merchant.id });
      db.prepare("DELETE FROM filings WHERE transaction_id = ?").run(id);
    }
    applyExtras(db, id, edit);
    tx = getTransaction(db, id);

    const given = edit.categoryId != null || edit.treatment !== undefined || edit.splits !== undefined
      || edit.paybackLinks !== undefined;
    const next = classify(db, tx, edit);
    const reclassified = next.categoryId !== tx.categoryId || next.treatment !== tx.treatment;
    const relinked =
      (edit.splits !== undefined
        && !sameList(edit.splits, tx.splits, (s) => `${s.categoryId}:${s.amountCents}:${s.note ?? ""}`))
      || (edit.paybackLinks !== undefined
        && !sameList(edit.paybackLinks, tx.paybacks.filter((l) => l.paybackTxId === id),
          (l) => `${l.expenseTxId}:${l.amountCents}`));
    const starts = tx.status === "unreviewed"
      && (edit.categoryId != null || next.treatment !== "normal" || !!edit.splits?.length);
    // Choosing anything for a skipped row files it properly, even Miscellaneous again.
    const refiled = given && isSkipped(db, id);
    // A new direction needs the category checked again.
    const turned = moved.includes("direction") && tx.status === "filed";

    let learned = false;
    if (starts || turned || refiled || (tx.status === "filed" && given && (reclassified || relinked))) {
      // Only links or splits changing says nothing new about the merchant.
      const learns = edit.scope !== "once" && (starts || refiled || reclassified);
      fileByUser(db, id, edit, learns ? "teach" : "once");
      learned = learns;
      tx = getTransaction(db, id);
    }

    let updated = 0;
    if (edit.scope === "always") {
      if (tx.merchantId === null) throw new RepoError("This transaction has no merchant to make a rule for.");
      if (tx.status !== "filed") throw new RepoError("Choose a category before making it a rule.");
      if (tx.splits.length) throw new RepoError("A split cannot be made into a rule.");
      updated = applyRule(db, tx.merchantId, tx.direction, tx, edit.updatePast === true, id);
    }
    if (tx.merchantId !== null && (learned || edit.scope === "always")) {
      fileRemaining(db, tx.merchantId, tx.direction);
    }
    matchDeposits(db);
    return updated;
  })();
  return { tx: one(db, id), updatedPast };
}

export function removeTransaction(db: Database, id: number): void {
  db.transaction(() => {
    getTransaction(db, id);
    const partners = partnersOf(db, [id]);
    deleteManualTransaction(db, id);
    sendToReview(db, partners);
    clearUndo(db); // an older entry could bring back parts of the deleted row
    matchDeposits(db);
  })();
}

export interface BulkEdit {
  ids: number[];
  categoryId?: number;
  treatment?: Treatment;
  addTags?: string[];
  personName?: string | null;
}

/** All or nothing. */
export function bulkEdit(db: Database, edit: BulkEdit): { updated: number } {
  return db.transaction(() => {
    const ids = [...new Set(edit.ids)];
    const learned = new Map<string, [number, Direction]>();
    for (const id of ids) {
      const tx = getTransaction(db, id);
      applyExtras(db, id, { personName: edit.personName });
      if (edit.categoryId === undefined && edit.treatment === undefined) continue;
      const next = classify(db, tx, edit);
      const unchanged = next.categoryId === tx.categoryId && next.treatment === tx.treatment;
      if (tx.status === "filed" && unchanged && !isSkipped(db, id)) continue;
      try {
        fileByUser(db, id, edit, "teach");
      } catch (error) {
        if (!(error instanceof RepoError)) throw error;
        throw new RepoError(`Nothing was changed. ${readableDate(tx.date)} ${tx.merchantName} ${formatCents(tx.amountCents)}: ${error.message}`, error.code);
      }
      if (tx.merchantId !== null) learned.set(`${tx.merchantId} ${tx.direction}`, [tx.merchantId, tx.direction]);
    }
    if (edit.addTags?.length) addTags(db, ids, edit.addTags);
    for (const [merchantId, direction] of learned.values()) fileRemaining(db, merchantId, direction);
    matchDeposits(db);
    return { updated: ids.length };
  })();
}

/** How many are offered at first on each side of the payback's date, the nearest ones. */
const CANDIDATES = 30;
/** However many that is, everything this many days after the payback is offered. */
const DAYS_AFTER = 10;

/**
 * Expenses this payback can be linked to, newest first: those not yet fully paid back, and those already linked
 * to it. They run from after the payback's date to before it, because people also pay in advance. Without a
 * search, only the nearest `later` and `earlier` ones, and whether there are more on each side. Bank fees and cash machine withdrawals are only found by searching.
 * `availableCents` is what it could take, so its own link is not counted against it.
 */
export function candidates(
  db: Database, paybackTxId: number, q = "", { later = CANDIDATES, earlier = CANDIDATES } = {},
): PaybackCandidates {
  const currencies = new Map(listAccounts(db).map((a) => [a.id, a.currency]));
  const payback = getTransaction(db, paybackTxId);
  const currency = currencies.get(payback.accountId);
  const fees = systemCategoryIds(db).fees;
  const find = q.trim().toLowerCase();

  const found = queryTransactions(db, { direction: "out", treatment: "normal", sort: "date", order: "desc" })
    .flatMap((tx) => {
      if (tx.id === paybackTxId || currencies.get(tx.accountId) !== currency) return [];
      const links = tx.paybacks.filter((l) => l.expenseTxId === tx.id);
      const linked = links.some((l) => l.paybackTxId === paybackTxId);
      const availableCents = tx.amountCents
        - links.filter((l) => l.paybackTxId !== paybackTxId).reduce((sum, l) => sum + l.amountCents, 0);
      const text = `${tx.merchantName} ${tx.rawText} ${tx.note ?? ""} ${tx.personName ?? ""}`.toLowerCase();
      const unrepayable = tx.paymentType === "Fee" || tx.paymentType === "ATM" || tx.categoryId === fees;
      if (availableCents <= 0 || !text.includes(find) || (unrepayable && !find && !linked)) return [];
      return [{ linked, tx, availableCents }];
    });
  const show = (rows: typeof found) => rows.map(({ tx, availableCents }) => ({ tx, availableCents }));
  if (find) return { rows: show(found), moreLater: false, moreEarlier: false };
  const after = found.filter((c) => c.tx.date > payback.date).length;
  const soon = addDays(payback.date, DAYS_AFTER);
  const beyond = found.filter((c) => c.tx.date > soon).length;
  const from = Math.max(0, Math.min(after - later, beyond));
  const to = after + earlier;
  return {
    rows: show(found.filter((c, i) => c.linked || (i >= from && i < to))),
    moreLater: from > 0, moreEarlier: found.length > to,
  };
}

const amount = (cents: Cents) => formatCents(cents).replaceAll(",", "");

/** Quoted when needed. Text a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvText(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function exportCsv(db: Database, filter: TxFilter): string {
  const accounts = new Map(listAccounts(db).map((a) => [a.id, a]));
  const categories = new Map(listCategories(db).map((c) => [c.id, c.name]));
  const header = ["Date", "Account", "Currency", "Direction", "Amount", "Counted", "Merchant", "Category", "Treatment",
    "Payment type", "Person", "Tags", "Note", "Status", "Purchase date", "Original currency", "Original amount",
    "Bank text"];
  const lines = queryTransactions(db, filter).map((t) => {
    const account = accounts.get(t.accountId)!;
    const category = t.splits.length
      ? t.splits.map((s) => `${categories.get(s.categoryId)} ${amount(s.amountCents)}`).join("; ")
      : t.categoryId === null ? "" : categories.get(t.categoryId)!;
    return [
      t.date, csvText(account.name), account.currency, t.direction, amount(t.amountCents), amount(t.countedCents),
      csvText(t.merchantName), csvText(category), t.treatment.replace("_", " "), csvText(t.paymentType),
      csvText(t.personName ?? ""), csvText(t.tags.map((g) => g.name).join("; ")), csvText(t.note ?? ""), t.status,
      t.purchaseDate ?? "", csvText(t.originalCurrency ?? ""), csvText(t.originalAmount ?? ""), csvText(t.rawText),
    ].join(",");
  });
  return `\ufeff${[header.join(","), ...lines].join("\r\n")}\r\n`;
}
