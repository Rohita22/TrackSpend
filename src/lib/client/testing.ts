/** Made-up data for the tests of this folder. */
import type { Category, ReviewCard, ReviewQueue, Transaction } from "@/shared/types";

const SPENDING = ["Food & Drinks", "Groceries", "Transport", "Shopping", "Personal Care", "Entertainment",
  "Subscriptions & Phone", "Driving Lessons", "Gifts", "Family & Friends", "Cash", "Investment", "Fees", "Miscellaneous"];
const INCOME = ["Salary", "Family", "Interest & Cashback", "Miscellaneous"];
const SYSTEM: Record<number, Category["systemKey"]> =
  { 11: "cash", 12: "investment", 13: "fees", 14: "misc_out", 17: "interest", 18: "misc_in" };

export const category = (id: number, name: string, patch: Partial<Category> = {}): Category => ({
  id, name, kind: "spending", color: `cat-${id}`, sort: id, archived: false, systemKey: null, ...patch,
});

export const categories = [...SPENDING, ...INCOME].map((name, i) =>
  category(i + 1, name, { kind: i < SPENDING.length ? "spending" : "income", systemKey: SYSTEM[i + 1] ?? null }));

export const tx = (id: number, patch: Partial<Transaction> = {}): Transaction => ({
  id, accountId: 1, importId: 1, date: "2026-10-08", valueDate: null, purchaseDate: null, direction: "out",
  amountCents: 3000, balanceCents: null, merchantId: id, merchantName: `Shop ${id}`, merchantKind: "business",
  bankType: "DEBIT PURCHASE", paymentType: "Debit card", rawText: `DEBIT PURCHASE\nxx-0000 SHOP ${id}`,
  originalCurrency: null, originalAmount: null, feeForTxId: null, status: "unreviewed", filedBy: null, reason: null,
  categoryId: null, treatment: "normal", personId: null, personName: null, note: null, tags: [], splits: [],
  paybacks: [], countedCents: 0, ...patch,
});

export const card = (id: number, patch: Partial<Transaction> = {}, rest: Partial<ReviewCard> = {}): ReviewCard => ({
  tx: tx(id, patch), suggestedCategoryId: null, suggestedTreatment: null, reason: "New to me", ...rest,
});

export const queue = (cards: ReviewCard[], done = 0, total = done + cards.length, canUndo = done > 0): ReviewQueue =>
  ({ cards, left: total - done, done, total, canUndo });
